<style scoped>
.webcam-app {
	display: flex;
	flex-direction: column;
	min-height: 360px;
}

.webcam-app-toolbar {
	flex: 0 0 auto;
}

.webcam-app-grid {
	flex: 1 1 auto;
	display: grid;
	gap: 8px;
	min-height: 0;
}

.webcam-app-help {
	max-width: 760px;
	margin: 0 auto;
}

.webcam-app-help code {
	user-select: all;
}
</style>

<template>
	<div class="webcam-app" :style="{ height: panelHeight }">
		<v-toolbar class="webcam-app-toolbar mb-2" dense flat rounded>
			<v-toolbar-title class="mr-4">
				<v-icon class="mr-1">mdi-video</v-icon> {{ $t('panel.webcamApp.caption') }}
			</v-toolbar-title>

			<template v-if="ready">
				<v-btn color="primary" small :disabled="!canAddCamera" @click="addCamera" class="mr-3">
					<v-icon small class="mr-1">mdi-plus</v-icon> {{ $t('panel.webcamApp.addCamera') }}
				</v-btn>

				<v-btn-toggle v-model="layout" mandatory dense class="mr-3">
					<v-btn small value="auto" :title="$t('panel.webcamApp.layoutAuto')">
						<v-icon small>mdi-auto-fix</v-icon>
					</v-btn>
					<v-btn small value="horizontal" :title="$t('panel.webcamApp.layoutHorizontal')">
						<v-icon small>mdi-view-column</v-icon>
					</v-btn>
					<v-btn small value="vertical" :title="$t('panel.webcamApp.layoutVertical')">
						<v-icon small>mdi-view-agenda</v-icon>
					</v-btn>
					<v-btn small value="grid" :title="$t('panel.webcamApp.layoutGrid')">
						<v-icon small>mdi-view-grid</v-icon>
					</v-btn>
				</v-btn-toggle>

				<v-switch v-model="showStats" :label="$t('panel.webcamApp.showStats')" hide-details dense class="mt-0"></v-switch>
			</template>

			<v-spacer></v-spacer>

			<span v-if="ready" class="caption mr-2 hidden-sm-and-down">
				{{ $tc('panel.webcamApp.camerasDetected', devices.length, [devices.length]) }}
			</span>
			<v-btn v-if="ready" icon small :loading="enumerating" @click="refresh" :title="$t('panel.webcamApp.refresh')">
				<v-icon small>mdi-refresh</v-icon>
			</v-btn>
		</v-toolbar>

		<!-- Browser blocks cameras on plain HTTP addresses -->
		<v-card v-if="!secure || !supported" class="webcam-app-help pa-2" outlined>
			<v-card-title>
				<v-icon color="orange" class="mr-2">mdi-shield-alert-outline</v-icon> {{ $t('panel.webcamApp.insecure.title') }}
			</v-card-title>
			<v-card-text>
				<p>{{ $t('panel.webcamApp.insecure.explanation') }}</p>

				<div class="subtitle-2 mb-1">{{ $t('panel.webcamApp.insecure.address') }}</div>
				<div class="d-flex align-center mb-4">
					<code class="mr-2">{{ origin }}</code>
					<v-btn x-small @click="copyOrigin">
						<v-icon x-small class="mr-1">mdi-content-copy</v-icon> {{ copied ? $t('panel.webcamApp.insecure.copied') : $t('panel.webcamApp.insecure.copy') }}
					</v-btn>
				</div>

				<div class="subtitle-2">Google Chrome / Microsoft Edge</div>
				<ol class="mb-3">
					<li v-html="$t('panel.webcamApp.insecure.chrome1')"></li>
					<li>{{ $t('panel.webcamApp.insecure.chrome2') }}</li>
					<li>{{ $t('panel.webcamApp.insecure.chrome3') }}</li>
				</ol>

				<div class="subtitle-2">Mozilla Firefox</div>
				<ol class="mb-3">
					<li v-html="$t('panel.webcamApp.insecure.firefox1')"></li>
					<li>{{ $t('panel.webcamApp.insecure.firefox2') }}</li>
				</ol>

				<div class="subtitle-2">Safari (macOS)</div>
				<ol>
					<li>{{ $t('panel.webcamApp.insecure.safari1') }}</li>
				</ol>
			</v-card-text>
		</v-card>

		<!-- Permission denied -->
		<v-alert v-else-if="permission === 'denied'" type="warning" outlined class="webcam-app-help">
			{{ $t('panel.webcamApp.permissionDenied') }}
			<div class="mt-3">
				<v-btn small @click="refresh"><v-icon small class="mr-1">mdi-refresh</v-icon> {{ $t('panel.webcamApp.retry') }}</v-btn>
			</div>
		</v-alert>

		<!-- No camera connected -->
		<v-alert v-else-if="initialized && devices.length === 0 && tiles.length === 0" type="info" outlined class="webcam-app-help">
			{{ $t('panel.webcamApp.noCamerasHint') }}
		</v-alert>

		<div v-else-if="tiles.length > 0" class="webcam-app-grid" :style="gridStyle">
			<camera-tile v-for="tile in tiles" :key="tile.id" :tile="tile" :active="active && initialized" :show-stats="showStats"
						 :used-device-ids="usedDeviceIds" @remove="removeCamera(tile)"></camera-tile>
		</div>
	</div>
</template>

<script>
'use strict'

import { cameraState, cameraConfig, saveConfig, makeTile, refreshDevices, watchDevices, resolveDevice, isSecureOrigin, isSupported, Layout, MaxCameras } from '@/utils/cameraManager.js'

export default {
	computed: {
		devices() { return cameraState.devices; },
		permission() { return cameraState.permission; },
		enumerating() { return cameraState.enumerating; },
		tiles() { return cameraConfig.tiles; },
		panelHeight() {
			// Fill the window between the top bar and the bottom navigation (if shown), minus the page padding
			const app = this.$vuetify.application;
			return `calc(100vh - ${app.top + app.bottom + 24}px)`;
		},
		ready() { return this.secure && this.supported && this.permission !== 'denied'; },
		usedDeviceIds() {
			return this.tiles.map(tile => resolveDevice(tile)).filter(device => device).map(device => device.deviceId);
		},
		canAddCamera() {
			return this.tiles.length < MaxCameras && this.devices.some(device => !this.usedDeviceIds.includes(device.deviceId));
		},
		layout: {
			get() { return cameraConfig.layout; },
			set(value) { cameraConfig.layout = value; saveConfig(); }
		},
		showStats: {
			get() { return cameraConfig.showStats; },
			set(value) { cameraConfig.showStats = value; saveConfig(); }
		},
		gridStyle() {
			const count = Math.max(1, this.tiles.length);
			let layout = this.layout;
			if (layout === Layout.auto) {
				layout = (count <= 2) ? Layout.horizontal : Layout.grid;
			}

			let columns, rows;
			if (layout === Layout.horizontal) {
				columns = count;
				rows = 1;
			} else if (layout === Layout.vertical) {
				columns = 1;
				rows = count;
			} else {
				columns = Math.ceil(Math.sqrt(count));
				rows = Math.ceil(count / columns);
			}
			return {
				gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
				gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`
			};
		}
	},
	data() {
		return {
			active: true,
			initialized: false,
			secure: isSecureOrigin(),
			supported: isSupported(),
			origin: location.origin,
			copied: false
		}
	},
	methods: {
		async refresh() {
			cameraState.permission = (cameraState.permission === 'denied') ? 'unknown' : cameraState.permission;
			await refreshDevices();
			this.addFirstCamera();
		},
		addFirstCamera() {
			// Show the first camera right away when nothing is set up yet
			if (this.tiles.length === 0 && this.devices.length > 0) {
				this.addCamera();
			}
		},
		addCamera() {
			const freeDevice = this.devices.find(device => !this.usedDeviceIds.includes(device.deviceId));
			if (freeDevice && this.tiles.length < MaxCameras) {
				cameraConfig.tiles.push(makeTile({ deviceId: freeDevice.deviceId, label: freeDevice.label }));
				saveConfig();
			}
		},
		removeCamera(tile) {
			cameraConfig.tiles = cameraConfig.tiles.filter(item => item !== tile);
			saveConfig();
		},
		async copyOrigin() {
			try {
				await navigator.clipboard.writeText(this.origin);
			} catch (e) {
				// Clipboard API is not available on insecure origins in every browser, fall back to a hidden textarea
				const textarea = document.createElement('textarea');
				textarea.value = this.origin;
				document.body.appendChild(textarea);
				textarea.select();
				document.execCommand('copy');
				document.body.removeChild(textarea);
			}
			this.copied = true;
			setTimeout(() => { this.copied = false; }, 2000);
		},
		async initialize() {
			if (!this.secure || !this.supported) {
				return;
			}

			watchDevices();
			await refreshDevices();
			this.initialized = true;
			this.addFirstCamera();
		}
	},
	mounted() {
		this.initialize();
	},
	// The router view is kept alive, so release the cameras whenever this page is left
	activated() {
		this.active = true;
		if (this.initialized) {
			refreshDevices();
		}
	},
	deactivated() {
		this.active = false;
	}
}
</script>
