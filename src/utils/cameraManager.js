'use strict'

// Webcam APP - shared access to the USB / built-in cameras of the computer viewing the dashboard.
// Uses only standard browser APIs (navigator.mediaDevices), so it works the same on Windows, macOS and Linux.

import Vue from 'vue'

import { getLocalSetting, setLocalSetting } from './localStorage.js'

const configKey = 'webcamApp'

export const Layout = {
	auto: 'auto',
	horizontal: 'horizontal',		// side by side
	vertical: 'vertical',			// stacked
	grid: 'grid'
}

export const Resolutions = {
	auto: null,
	'480p': { width: 640, height: 480 },
	'720p': { width: 1280, height: 720 },
	'1080p': { width: 1920, height: 1080 }
}

export const MaxCameras = 9

// Camera state shared by every component
export const cameraState = Vue.observable({
	devices: [],					// [{ deviceId, label, displayName }]
	permission: 'unknown',			// unknown | granted | denied
	enumerating: false,
	error: null
});

// Per-computer configuration. Camera IDs only make sense on the PC/browser that created them,
// so this is kept in its own local storage entry and is never synced to the printer.
function defaultConfig() {
	return {
		layout: Layout.auto,
		showStats: true,
		tiles: []
	};
}

function loadConfig() {
	const stored = getLocalSetting(configKey);
	const config = defaultConfig();
	if (stored instanceof Object) {
		if (Object.values(Layout).includes(stored.layout)) {
			config.layout = stored.layout;
		}
		if (typeof stored.showStats === 'boolean') {
			config.showStats = stored.showStats;
		}
		if (stored.tiles instanceof Array) {
			config.tiles = stored.tiles.slice(0, MaxCameras).map(makeTile);
		}
	}
	return config;
}

export const cameraConfig = Vue.observable(loadConfig());

export function saveConfig() {
	setLocalSetting(configKey, {
		layout: cameraConfig.layout,
		showStats: cameraConfig.showStats,
		tiles: cameraConfig.tiles.map(tile => ({
			id: tile.id,
			deviceId: tile.deviceId,
			label: tile.label,
			resolution: tile.resolution,
			rotation: tile.rotation,
			flip: tile.flip
		}))
	});
}

let nextTileId = 1;
export function makeTile(data = {}) {
	return {
		id: (typeof data.id === 'number') ? data.id : Date.now() + (nextTileId++),
		deviceId: data.deviceId || null,
		label: data.label || '',
		resolution: Object.keys(Resolutions).includes(data.resolution) ? data.resolution : '720p',
		rotation: [0, 90, 180, 270].includes(data.rotation) ? data.rotation : 0,
		flip: ['none', 'x', 'y', 'both'].includes(data.flip) ? data.flip : 'none'
	};
}

// Browser support checks
export function isSecureOrigin() {
	return window.isSecureContext === true;
}

export function isSupported() {
	return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && navigator.mediaDevices.enumerateDevices);
}

// Translate getUserMedia errors into a stable error code used by the UI
export function getErrorCode(e) {
	switch (e && e.name) {
		case 'NotAllowedError':
		case 'PermissionDeniedError':
		case 'SecurityError':
			return 'denied';
		case 'NotReadableError':
		case 'TrackStartError':
		case 'AbortError':
			return 'busy';
		case 'NotFoundError':
		case 'DevicesNotFoundError':
			return 'notFound';
		case 'OverconstrainedError':
		case 'ConstraintNotSatisfiedError':
			return 'overconstrained';
		default:
			return 'unknown';
	}
}

function stopStream(stream) {
	if (stream) {
		stream.getTracks().forEach(track => track.stop());
	}
}

// Ask the browser for camera permission once. Device labels stay empty until this has been granted.
export async function requestPermission() {
	if (!isSupported()) {
		return false;
	}
	try {
		const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
		stopStream(stream);
		cameraState.permission = 'granted';
		cameraState.error = null;
		return true;
	} catch (e) {
		const code = getErrorCode(e);
		if (code === 'denied') {
			cameraState.permission = 'denied';
		} else if (code === 'notFound') {
			cameraState.devices = [];
		} else if (code === 'busy') {
			// The camera exists but is used by something else. Permission was granted nevertheless.
			cameraState.permission = 'granted';
		}
		cameraState.error = code;
		return code === 'busy';
	}
}

let enumeratePromise = null;
export function refreshDevices() {
	if (!enumeratePromise) {
		enumeratePromise = doRefreshDevices().finally(() => { enumeratePromise = null; });
	}
	return enumeratePromise;
}

async function doRefreshDevices() {
	if (!isSupported()) {
		return;
	}

	cameraState.enumerating = true;
	try {
		let devices = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput');
		if (devices.length > 0 && devices.every(device => !device.label) && cameraState.permission !== 'denied') {
			// No labels means no permission yet - ask for it and enumerate again
			if (await requestPermission()) {
				devices = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput');
			}
		} else if (devices.some(device => device.label)) {
			cameraState.permission = 'granted';
		}

		if (devices.every(device => !device.label || !device.deviceId) && cameraState.permission !== 'granted') {
			// Without permission the browser only reports anonymous placeholders that cannot be opened
			cameraState.devices = [];
			return;
		}

		// Give identical cameras (e.g. two of the same USB model) distinguishable names
		const labelCount = {}, labelIndex = {};
		devices.forEach(device => { labelCount[device.label] = (labelCount[device.label] || 0) + 1; });
		cameraState.devices = devices.map((device, index) => {
			const baseLabel = device.label || `Camera ${index + 1}`;
			let displayName = baseLabel;
			if (device.label && labelCount[device.label] > 1) {
				labelIndex[device.label] = (labelIndex[device.label] || 0) + 1;
				displayName = `${baseLabel} #${labelIndex[device.label]}`;
			}
			return { deviceId: device.deviceId, label: device.label, displayName };
		});
	} catch (e) {
		console.warn('[webcam-app] Failed to enumerate cameras', e);
		cameraState.error = getErrorCode(e);
	} finally {
		cameraState.enumerating = false;
	}
}

// Find a device for a saved tile. Device IDs may change (e.g. after clearing site data),
// so fall back to the camera name if the ID is no longer known.
export function resolveDevice(tile) {
	if (tile.deviceId) {
		const byId = cameraState.devices.find(device => device.deviceId === tile.deviceId);
		if (byId) {
			return byId;
		}
	}
	if (tile.label) {
		return cameraState.devices.find(device => device.label === tile.label) || null;
	}
	return null;
}

export async function openCamera(deviceId, resolution) {
	const video = { deviceId: { exact: deviceId } };
	const size = Resolutions[resolution];
	if (size) {
		video.width = { ideal: size.width };
		video.height = { ideal: size.height };
	}
	video.frameRate = { ideal: 30 };

	try {
		return await navigator.mediaDevices.getUserMedia({ video, audio: false });
	} catch (e) {
		if (getErrorCode(e) === 'overconstrained') {
			// Retry without size hints, only the camera itself is mandatory
			return await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId } }, audio: false });
		}
		throw e;
	}
}

export { stopStream }

// Keep the list up to date when cameras are plugged in or removed
let watching = false;
export function watchDevices() {
	if (!watching && isSupported()) {
		watching = true;
		if (navigator.mediaDevices.addEventListener) {
			navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
		} else {
			navigator.mediaDevices.ondevicechange = refreshDevices;
		}
	}
}
