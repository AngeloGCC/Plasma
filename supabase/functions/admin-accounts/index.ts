// Supabase Edge Function: admin-accounts
// Deploy via Supabase Dashboard -> Edge Functions -> Create function "admin-accounts" (ou CLI: supabase functions deploy admin-accounts)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function randomDigits(len: number): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => String(b % 10)).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const authHeader = req.headers.get('Authorization') || '';

  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Não autenticado.' }, 401);

  // Verifica quem está chamando usando o JWT do usuário
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await callerClient.auth.getUser();
  if (userErr || !userData?.user) return json({ error: 'Sessão inválida.' }, 401);

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Checa permissão usando o próprio JWT do usuário (respeita RLS accounts_self_or_admin_read)
  const { data: callerAcc, error: callerAccErr } = await callerClient
    .from('accounts')
    .select('id, role, active')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (callerAccErr) {
    return json({ error: `Erro ao verificar permissão Admin: ${callerAccErr.message}` }, 500);
  }
  if (!callerAcc || callerAcc.role !== 'admin' || !callerAcc.active) {
    // Fallback com service_role caso RLS impeça leitura direta
    const { data: srvAcc, error: srvErr } = await adminClient
      .from('accounts')
      .select('id, role, active')
      .eq('id', userData.user.id)
      .maybeSingle();
    if (srvErr) {
      return json({ error: `Erro service_role ao ler conta: ${srvErr.message}` }, 500);
    }
    if (!srvAcc || srvAcc.role !== 'admin' || !srvAcc.active) {
      return json({ error: `Acesso restrito ao administrador. (role=${srvAcc?.role || 'none'}, active=${srvAcc?.active ?? 'none'})` }, 403);
    }
  }

  try {
    if (req.method === 'GET') {
      const { data, error } = await adminClient
        .from('accounts')
        .select('id, user_id, display_name, password_hint, role, active, created_at')
        .order('created_at', { ascending: true });
      if (error) return json({ error: error.message }, 500);
      return json(
        (data || []).map((a) => ({
          id: a.id,
          username: a.user_id,
          displayName: a.display_name || a.user_id,
          password: a.password_hint || '••••••',
          role: a.role,
          active: a.active,
          createdAt: a.created_at,
        }))
      );
    }

    const body = await req.json().catch(() => ({}));

    if (req.method === 'POST') {
      const userId = String(body.username || randomDigits(10)).trim();
      const password = String(body.password || randomDigits(6)).trim();
      const displayName = String(body.displayName || '').trim().slice(0, 40);
      const role = body.role === 'admin' ? 'admin' : 'user';

      if (!/^\d{10}$/.test(userId)) return json({ error: 'O username deve ter 10 dígitos.' }, 400);
      if (password.length < 6) return json({ error: 'A senha deve ter pelo menos 6 caracteres.' }, 400);

      const email = `${userId}@plasma.local`;
      const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { user_id: userId, display_name: displayName || userId },
      });
      if (authErr || !createdAuth?.user) {
        return json({ error: authErr?.message || 'Erro ao criar usuário.' }, 400);
      }

      const uid = createdAuth.user.id;
      const { error: accErr } = await adminClient.from('accounts').insert({
        id: uid,
        user_id: userId,
        display_name: displayName || userId,
        password_hint: password,
        role,
        active: true,
      });
      if (accErr) {
        await adminClient.auth.admin.deleteUser(uid);
        return json({ error: accErr.message }, 400);
      }

      // Cria perfil Master inicial já com o nome público informado
      await adminClient.from('profiles').insert({
        account_id: uid,
        name: displayName || 'Principal',
        avatar: '🎬',
        color: '#8b5cf6',
        is_master: true,
      });

      return json({ ok: true, id: uid, username: userId, password }, 201);
    }

    if (req.method === 'PUT') {
      const id = String(body.id || '').trim();
      if (!id) return json({ error: 'ID obrigatório.' }, 400);
      const updates: Record<string, unknown> = {};
      if (body.displayName !== undefined) updates.display_name = String(body.displayName).trim().slice(0, 40);
      if (body.active !== undefined && id !== userData.user.id) updates.active = Boolean(body.active);
      if (body.role !== undefined && id !== userData.user.id) updates.role = body.role === 'admin' ? 'admin' : 'user';
      if (body.password && String(body.password).trim().length >= 6) {
        const pw = String(body.password).trim();
        await adminClient.auth.admin.updateUserById(id, { password: pw });
        updates.password_hint = pw;
      }
      if (Object.keys(updates).length) {
        const { error } = await adminClient.from('accounts').update(updates).eq('id', id);
        if (error) return json({ error: error.message }, 400);
      }
      return json({ ok: true });
    }

    if (req.method === 'DELETE') {
      const id = String(body.id || '').trim();
      if (!id) return json({ error: 'ID obrigatório.' }, 400);
      if (id === userData.user.id) return json({ error: 'Você não pode excluir sua própria conta Admin.' }, 400);
      const { error } = await adminClient.auth.admin.deleteUser(id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: 'Método não suportado.' }, 405);
  } catch (err) {
    return json({ error: String((err as Error)?.message || err) }, 500);
  }
});
