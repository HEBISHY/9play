/**
 * This module is responsible on handling all the inter process communications
 * between the frontend to the electron backend.
 */

import { app, BrowserWindow, ipcMain, Notification } from 'electron';
import { SHOW_SYSTEM_NOTIFICATION } from '@iptvnator/shared/interfaces';
import * as os from 'os';
import { environment } from '../../environments/environment';
import {
    DEBUG_TRACE_EVENT_CHANNEL,
    isRendererApiTraceEnabled,
    trace,
} from '../services/debug-trace';
import { createLogger } from '@iptvnator/shared/logging';
import { handleBridgeInvoke } from './bridge-invoke-handler';

const logger = createLogger('App');

export default class ElectronEvents {
    static bootstrapElectronEvents(): Electron.IpcMain {
        return ipcMain;
    }
}

// Retrieve app version
handleBridgeInvoke(ipcMain, 'getAppVersion', (event) => {
    logger.info(`Fetching application version... [v${environment.version}]`);

    return environment.version;
});

// Handle App termination
ipcMain.on('quit', (event, code) => {
    app.exit(code);
});

ipcMain.on(DEBUG_TRACE_EVENT_CHANNEL, (event, payload) => {
    if (!isRendererApiTraceEnabled()) {
        return;
    }

    trace('renderer-api', 'event', {
        payload,
        senderId: event.sender.id,
        url: event.sender.getURL(),
    });
});

// Get local IP addresses for remote control URL display
handleBridgeInvoke(ipcMain, 'getLocalIpAddresses', () => {
    const interfaces = os.networkInterfaces();
    const addresses: string[] = [];

    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name] || []) {
            // Skip internal (loopback) and non-IPv4 addresses
            if (iface.family === 'IPv4' && !iface.internal) {
                addresses.push(iface.address);
            }
        }
    }

    return addresses;
});

// OS notification for match/EPG reminders. Shown from the main process:
// renderer web Notifications are silently dropped on Windows when the
// process identity (AppUserModelID, set in main.ts) is missing, and the
// in-app toast is invisible while the window is minimized or covered.
ipcMain.handle(
    SHOW_SYSTEM_NOTIFICATION,
    (event, title: unknown, body: unknown) => {
        if (!Notification.isSupported()) return false;
        const safeTitle = String(title ?? '').slice(0, 120) || '9PLAY';
        const safeBody = String(body ?? '').slice(0, 300);
        const notification = new Notification({
            title: safeTitle,
            body: safeBody,
        });
        notification.on('click', () => {
            const window = BrowserWindow.fromWebContents(event.sender);
            if (!window || window.isDestroyed()) return;
            if (window.isMinimized()) window.restore();
            window.show();
            window.focus();
        });
        notification.show();
        return true;
    }
);
