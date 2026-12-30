'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('plasmaBridge', {
  isElectron: true,
  getAdblockStatus: () => ipcRenderer.invoke('plasma:adblock-status'),
  setAdblockEnabled: (enabled) => ipcRenderer.invoke('plasma:adblock-toggle', Boolean(enabled)),
  setRedirectLock: (locked, allowedHost = '') =>
    ipcRenderer.invoke('plasma:redirect-lock', { locked: Boolean(locked), allowedHost: String(allowedHost || '') }),
  allowNavigation: (url, lockToHost = false, extraHosts = []) =>
    ipcRenderer.invoke('plasma:allow-navigation', {
      url: String(url || ''),
      lockToHost: Boolean(lockToHost),
      extraHosts: Array.isArray(extraHosts) ? extraHosts.map(String) : [],
    }),
  resetAdblockCount: () => ipcRenderer.invoke('plasma:adblock-reset-count'),
  openPlayerWindow: (url, title = 'Plasma Player') =>
    ipcRenderer.invoke('window:open-player', { url: String(url || ''), title: String(title || 'Plasma Player') }),
  clearPlayerCache: () => ipcRenderer.invoke('plasma:clear-player-cache'),
  getPlayerTracks: (webContentsId) =>
    ipcRenderer.invoke('plasma:player-get-tracks', { webContentsId: Number(webContentsId || 0) }),
  setPlayerAudioTrack: (webContentsId, payload = {}) =>
    ipcRenderer.invoke('plasma:player-set-audio', { webContentsId: Number(webContentsId || 0), ...payload }),
  setPlayerSubtitleTrack: (webContentsId, payload = {}) =>
    ipcRenderer.invoke('plasma:player-set-subtitle', { webContentsId: Number(webContentsId || 0), ...payload }),
  triggerAutoPlay: (webContentsId, allowCenterClick = false) =>
    ipcRenderer.invoke('plasma:player-autoplay', { webContentsId: Number(webContentsId || 0), allowCenterClick: Boolean(allowCenterClick) }),
  checkPlayerHealth: (webContentsId) =>
    ipcRenderer.invoke('plasma:player-check-health', { webContentsId: Number(webContentsId || 0) }),
  focusPlayerWebview: (webContentsId) =>
    ipcRenderer.invoke('plasma:player-focus', { webContentsId: Number(webContentsId || 0) }),
  getPlayerTime: (webContentsId) =>
    ipcRenderer.invoke('plasma:player-get-time', { webContentsId: Number(webContentsId || 0) }),
  seekPlayerBy: (webContentsId, deltaSec = 0, absoluteSec = null) =>
    ipcRenderer.invoke('plasma:player-seek', {
      webContentsId: Number(webContentsId || 0),
      deltaSec: Number(deltaSec || 0),
      absoluteSec: absoluteSec === null ? null : Number(absoluteSec),
    }),
  setFullScreen: (enabled) => ipcRenderer.invoke('plasma:set-fullscreen', Boolean(enabled)),
  getFullScreen: () => ipcRenderer.invoke('plasma:get-fullscreen'),
  onFullScreenChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, isFull) => callback(Boolean(isFull));
    ipcRenderer.on('plasma:fullscreen-changed', handler);
    return () => ipcRenderer.removeListener('plasma:fullscreen-changed', handler);
  },
  injectPlayerBarControls: (webContentsId) =>
    ipcRenderer.invoke('plasma:player-inject-bar', { webContentsId: Number(webContentsId || 0) }),
  onPlayerBarAction: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, action) => callback(String(action || ''));
    ipcRenderer.on('plasma:player-bar-action', handler);
    return () => ipcRenderer.removeListener('plasma:player-bar-action', handler);
  },
  onAdblockEvent: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('plasma:adblock-event', handler);
    return () => ipcRenderer.removeListener('plasma:adblock-event', handler);
  },
  getCapturedStreams: () => ipcRenderer.invoke('player:get-captured-streams'),
  clearCapturedStreams: () => ipcRenderer.invoke('player:clear-captured-streams'),
  onStreamCaptured: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('player:stream-captured', handler);
    return () => ipcRenderer.removeListener('player:stream-captured', handler);
  },
});
