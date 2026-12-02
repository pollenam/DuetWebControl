<style scoped>
.camera-tile {
	position: relative;
	display: flex;
	flex-direction: column;
	min-width: 0;
	min-height: 0;
	height: 100%;
	background-color: #000;
	border-radius: 4px;
	overflow: hidden;
}

.camera-toolbar {
	display: flex;
	align-items: center;
	gap: 4px;
	padding: 4px 6px;
	background-color: rgba(30, 30, 30, 0.95);
	flex: 0 0 auto;
}

.camera-select {
	flex: 1 1 auto;
	min-width: 0;
}

.camera-view {
	position: relative;
	flex: 1 1 auto;
	min-height: 120px;
	overflow: hidden;
}

.camera-view video {
	position: absolute;
	top: 50%;
	left: 50%;
	object-fit: contain;
	background-color: #000;
}

.camera-message {
	position: absolute;
	top: 0;
	right: 0;
	bottom: 0;
	left: 0;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	text-align: center;
	padding: 16px;
	color: #ddd;
}

.camera-stats {
	position: absolute;
	left: 8px;
	bottom: 8px;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	pointer-events: none;
}

.camera-stats .stat {
	background-color: rgba(0, 0, 0, 0.6);
	color: #fff;
	font-size: 12px;
	font-family: monospace;
	padding: 2px 6px;
	border-radius: 3px;
}
</style>

<template>
	<div class="camera-tile" ref="tile">
		<div class="camera-toolbar">
			<v-select class="camera-select" :value="selectedDeviceId" :items="deviceItems" :placeholder="$t('panel.webcamApp.selectCamera')"
					  :no-data-text="$t('panel.webcamApp.noCameras')" @change="selectDevice"
					  dense dark solo flat hide-details background-color="rgba(255,255,255,0.08)" prepend-inner-icon="mdi-webcam"></v-select>

			<v-menu offset-y left :close-on-content-click="false">
				<template #activator="{ on }">
					<v-btn icon small dark v-on="on" :title="$t('panel.webcamApp.options')">
						<v-icon small>mdi-cog</v-icon>
					</v-btn>
				</template>
				<v-card min-width="240">
					<v-card-text>
						<v-select v-model="resolution" :items="resolutionItems" :label="$t('panel.webcamApp.resolution')" dense hide-details class="mb-3"></v-select>
						<v-select v-model="rotation" :items="rotationItems" :label="$t('panel.webcamApp.rotation')" dense hide-details class="mb-3"></v-select>
						<v-select v-model="flip" :items="flipItems" :label="$t('panel.webcamApp.flip')" dense hide-details></v-select>
					</v-card-text>
				</v-card>
			</v-menu>

			<v-btn icon small dark :disabled="status !== 'live'" @click="snapshot" :title="$t('panel.webcamApp.snapshot')">
				<v-icon small>mdi-camera</v-icon>
			</v-btn>
			<v-btn icon small dark @click="toggleFullscreen" :title="$t('panel.webcamApp.fullscreen')">
				<v-icon small>{{ isFullscreen ? 'mdi-fullscreen-exit' : 'mdi-fullscreen' }}</v-icon>
			</v-btn>
			<v-btn icon small dark @click="$emit('remove')" :title="$t('panel.webcamApp.removeCamera')">
				<v-icon small>mdi-close</v-icon>
			</v-btn>
		</div>

		<div class="camera-view" ref="view">
			<video ref="video" v-show="status === 'live'" :style="videoStyle" autoplay muted playsinline></video>

			<div v-if="status !== 'live'" class="camera-message">
				<template v-if="status === 'starting'">
					<v-progress-circular indeterminate color="white" class="mb-2"></v-progress-circular>
					{{ $t('panel.webcamApp.starting') }}
				</template>
				<template v-else-if="status === 'idle'">
					<v-icon x-large color="grey" class="mb-2">mdi-webcam-off</v-icon>
					{{ $t('panel.webcamApp.selectCameraHint') }}
				</template>
				<template v-else-if="status === 'disconnected'">
					<v-icon x-large color="orange" class="mb-2">mdi-usb-port</v-icon>
					{{ $t('panel.webcamApp.disconnected') }}
				</template>
				<template v-else-if="status === 'paused'">
					<v-icon x-large color="grey" class="mb-2">mdi-pause-circle-outline</v-icon>
				</template>
				<template v-else>
					<v-icon x-large color="red lighten-1" class="mb-2">mdi-alert-circle-outline</v-icon>
					{{ $t(`panel.webcamApp.errors.${errorCode}`) }}
					<v-btn small class="mt-3" @click="restart">
						<v-icon small class="mr-1">mdi-refresh</v-icon> {{ $t('panel.webcamApp.retry') }}
					</v-btn>
				</template>
			</div>

			<div v-if="showStats && status === 'live'" class="camera-stats">
				<span class="stat">{{ fps.toFixed(1) }} fps</span>
				<span class="stat">{{ videoWidth }}×{{ videoHeight }}</span>
				<span v-if="droppedFrames !== null" class="stat">{{ $t('panel.webcamApp.dropped', [droppedFrames]) }}</span>
				<v-chip v-if="stalled" x-small color="red" text-color="white" label>{{ $t('panel.webcamApp.stalled') }}</v-chip>
				<v-chip v-else-if="lagging" x-small color="orange" text-color="white" label>{{ $t('panel.webcamApp.lagging') }}</v-chip>
				<v-chip v-else x-small color="green" text-color="white" label>{{ $t('panel.webcamApp.smooth') }}</v-chip>
			</div>
		</div>
	</div>
</template>

<script>
'use strict'

import saveAs from 'file-saver'

import { cameraState, resolveDevice, openCamera, stopStream, getErrorCode, refreshDevices, saveConfig, Resolutions } from '@/utils/cameraManager.js'

// A camera counts as lagging when it delivers less than this share of its negotiated frame rate...
const lagRatio = 0.6
// ...for this many consecutive seconds
const lagSeconds = 3
// No new frame for this long (ms) means the stream is stalled
const stallTimeout = 2000

export default {
	props: {
		tile: { type: Object, required: true },
		usedDeviceIds: { type: Array, default: () => [] },
		active: { type: Boolean, default: true },
		showStats: { type: Boolean, default: true }
	},
	computed: {
		devices() { return cameraState.devices; },
		selectedDeviceId() {
			const device = resolveDevice(this.tile);
			return device ? device.deviceId : null;
		},
		deviceItems() {
			return this.devices.map(device => ({
				text: device.displayName,
				value: device.deviceId,
				disabled: device.deviceId !== this.selectedDeviceId && this.usedDeviceIds.includes(device.deviceId)
			}));
		},
		resolutionItems() {
			return Object.keys(Resolutions).map(key => ({ text: (key === 'auto') ? this.$t('panel.webcamApp.resolutionAuto') : key, value: key }));
		},
		rotationItems() {
			return [0, 90, 180, 270].map(value => ({ text: `${value}°`, value }));
		},
		flipItems() {
			return [
				{ text: this.$t('panel.settingsWebcam.flipNone'), value: 'none' },
				{ text: this.$t('panel.settingsWebcam.flipX'), value: 'x' },
				{ text: this.$t('panel.settingsWebcam.flipY'), value: 'y' },
				{ text: this.$t('panel.settingsWebcam.flipBoth'), value: 'both' }
			];
		},
		resolution: {
			get() { return this.tile.resolution; },
			set(value) { this.tile.resolution = value; saveConfig(); this.restart(); }
		},
		rotation: {
			get() { return this.tile.rotation; },
			set(value) { this.tile.rotation = value; saveConfig(); }
		},
		flip: {
			get() { return this.tile.flip; },
			set(value) { this.tile.flip = value; saveConfig(); }
		},
		videoStyle() {
			const sideways = (this.tile.rotation === 90 || this.tile.rotation === 270);
			const scaleX = (this.tile.flip === 'x' || this.tile.flip === 'both') ? -1 : 1;
			const scaleY = (this.tile.flip === 'y' || this.tile.flip === 'both') ? -1 : 1;
			return {
				// When rotated sideways the video box must be swapped so it still fits the tile
				width: `${sideways ? this.viewHeight : this.viewWidth}px`,
				height: `${sideways ? this.viewWidth : this.viewHeight}px`,
				transform: `translate(-50%, -50%) rotate(${this.tile.rotation}deg) scale(${scaleX}, ${scaleY})`
			};
		}
	},
	data() {
		return {
			status: 'idle',				// idle | starting | live | error | disconnected | paused
			errorCode: 'unknown',
			stream: null,
			startToken: 0,

			viewWidth: 0,
			viewHeight: 0,
			resizeObserver: null,
			isFullscreen: false,

			fps: 0,
			videoWidth: 0,
			videoHeight: 0,
			droppedFrames: null,
			lagging: false,
			stalled: false,

			statsTimer: null,
			frameHandle: null,
			frameCount: 0,
			lastTotalFrames: null,
			lastStatsTime: 0,
			lastFrameTime: 0,
			slowSeconds: 0
		}
	},
	methods: {
		selectDevice(deviceId) {
			const device = this.devices.find(item => item.deviceId === deviceId);
			this.tile.deviceId = deviceId;
			this.tile.label = device ? device.label : '';
			saveConfig();
			this.restart();
		},
		async start() {
			const token = ++this.startToken;
			this.stop(false);

			if (!this.active) {
				this.status = 'paused';
				return;
			}

			const device = resolveDevice(this.tile);
			if (!device) {
				this.status = (this.tile.deviceId || this.tile.label) ? 'disconnected' : 'idle';
				return;
			}
			if (device.deviceId !== this.tile.deviceId) {
				// Same camera but the browser gave it a new ID
				this.tile.deviceId = device.deviceId;
				saveConfig();
			}

			this.status = 'starting';
			let stream;
			try {
				stream = await openCamera(device.deviceId, this.tile.resolution);
			} catch (e) {
				if (token === this.startToken) {
					console.warn(`[webcam-app] Failed to open camera ${device.displayName}`, e);
					this.errorCode = getErrorCode(e);
					this.status = 'error';
				}
				return;
			}

			if (token !== this.startToken) {
				// Another start/stop happened in the meantime
				stopStream(stream);
				return;
			}

			this.stream = stream;
			const track = stream.getVideoTracks()[0];
			if (track) {
				track.addEventListener('ended', this.onTrackEnded);
			}

			const video = this.$refs.video;
			video.srcObject = stream;
			try {
				await video.play();
			} catch (e) {
				// autoplay is allowed for muted videos, ignore spurious aborts
			}
			this.status = 'live';
			this.updateViewSize();
			this.startStats();
		},
		stop(updateStatus = true) {
			this.stopStats();
			if (this.stream) {
				const track = this.stream.getVideoTracks()[0];
				if (track) {
					track.removeEventListener('ended', this.onTrackEnded);
				}
				stopStream(this.stream);
				this.stream = null;
			}
			if (this.$refs.video) {
				this.$refs.video.srcObject = null;
			}
			if (updateStatus) {
				this.startToken++;
				this.status = 'paused';
			}
		},
		restart() {
			this.start();
		},
		onTrackEnded() {
			// Camera unplugged or taken away by the system
			this.stop(false);
			this.status = 'disconnected';
			refreshDevices();
		},

		startStats() {
			const video = this.$refs.video;
			const now = performance.now();
			this.frameCount = 0;
			this.lastTotalFrames = null;
			this.lastStatsTime = now;
			this.lastFrameTime = now;
			this.slowSeconds = 0;
			this.fps = 0;
			this.lagging = false;
			this.stalled = false;

			if (video.requestVideoFrameCallback) {
				const onFrame = () => {
					this.frameCount++;
					this.lastFrameTime = performance.now();
					if (this.stream) {
						this.frameHandle = video.requestVideoFrameCallback(onFrame);
					}
				};
				this.frameHandle = video.requestVideoFrameCallback(onFrame);
			}
			this.statsTimer = setInterval(this.updateStats, 1000);
		},
		stopStats() {
			if (this.statsTimer) {
				clearInterval(this.statsTimer);
				this.statsTimer = null;
			}
			const video = this.$refs.video;
			if (this.frameHandle !== null && video && video.cancelVideoFrameCallback) {
				video.cancelVideoFrameCallback(this.frameHandle);
			}
			this.frameHandle = null;
		},
		updateStats() {
			const video = this.$refs.video;
			if (!video || !this.stream) {
				return;
			}

			const now = performance.now();
			if (document.hidden) {
				// Browsers throttle hidden tabs, measurements would be meaningless
				this.lastStatsTime = now;
				this.lastFrameTime = now;
				this.frameCount = 0;
				this.lastTotalFrames = null;
				return;
			}

			const quality = video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
			let frames;
			if (video.requestVideoFrameCallback) {
				frames = this.frameCount;
				this.frameCount = 0;
			} else if (quality) {
				// Fallback for browsers without requestVideoFrameCallback
				const total = quality.totalVideoFrames;
				frames = (this.lastTotalFrames === null) ? 0 : Math.max(0, total - this.lastTotalFrames);
				this.lastTotalFrames = total;
				if (frames > 0) {
					this.lastFrameTime = now;
				}
			} else {
				frames = 0;
			}

			const elapsed = (now - this.lastStatsTime) / 1000;
			this.lastStatsTime = now;
			const measured = (elapsed > 0) ? frames / elapsed : 0;
			this.fps = (this.fps === 0) ? measured : this.fps * 0.5 + measured * 0.5;

			this.videoWidth = video.videoWidth;
			this.videoHeight = video.videoHeight;
			this.droppedFrames = quality ? quality.droppedVideoFrames : null;

			const track = this.stream.getVideoTracks()[0];
			const settings = (track && track.getSettings) ? track.getSettings() : {};
			const targetFps = settings.frameRate || 30;

			this.stalled = (now - this.lastFrameTime > stallTimeout) || (track && track.muted);
			if (measured < targetFps * lagRatio) {
				this.slowSeconds++;
			} else {
				this.slowSeconds = 0;
			}
			this.lagging = this.slowSeconds >= lagSeconds;
		},

		updateViewSize() {
			const view = this.$refs.view;
			if (view) {
				this.viewWidth = view.clientWidth;
				this.viewHeight = view.clientHeight;
			}
		},
		toggleFullscreen() {
			const tile = this.$refs.tile;
			if (this.isFullscreen) {
				(document.exitFullscreen || document.webkitExitFullscreen).call(document);
			} else {
				const request = tile.requestFullscreen || tile.webkitRequestFullscreen;
				if (request) {
					request.call(tile);
				}
			}
		},
		onFullscreenChange() {
			const element = document.fullscreenElement || document.webkitFullscreenElement;
			this.isFullscreen = (element === this.$refs.tile);
			this.$nextTick(this.updateViewSize);
		},
		snapshot() {
			const video = this.$refs.video;
			if (!video || !video.videoWidth) {
				return;
			}

			const sideways = (this.tile.rotation === 90 || this.tile.rotation === 270);
			const canvas = document.createElement('canvas');
			canvas.width = sideways ? video.videoHeight : video.videoWidth;
			canvas.height = sideways ? video.videoWidth : video.videoHeight;

			const context = canvas.getContext('2d');
			context.translate(canvas.width / 2, canvas.height / 2);
			context.rotate(this.tile.rotation * Math.PI / 180);
			context.scale((this.tile.flip === 'x' || this.tile.flip === 'both') ? -1 : 1, (this.tile.flip === 'y' || this.tile.flip === 'both') ? -1 : 1);
			context.drawImage(video, -video.videoWidth / 2, -video.videoHeight / 2);

			const device = resolveDevice(this.tile);
			const name = (device ? device.displayName : 'camera').replace(/[^a-z0-9]+/gi, '_');
			const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
			canvas.toBlob(blob => saveAs(blob, `webcam_${name}_${timestamp}.png`), 'image/png');
		}
	},
	mounted() {
		this.updateViewSize();
		if (window.ResizeObserver) {
			this.resizeObserver = new ResizeObserver(this.updateViewSize);
			this.resizeObserver.observe(this.$refs.view);
		} else {
			window.addEventListener('resize', this.updateViewSize);
		}
		document.addEventListener('fullscreenchange', this.onFullscreenChange);
		document.addEventListener('webkitfullscreenchange', this.onFullscreenChange);
		this.start();
	},
	beforeDestroy() {
		this.stop();
		if (this.resizeObserver) {
			this.resizeObserver.disconnect();
		} else {
			window.removeEventListener('resize', this.updateViewSize);
		}
		document.removeEventListener('fullscreenchange', this.onFullscreenChange);
		document.removeEventListener('webkitfullscreenchange', this.onFullscreenChange);
	},
	watch: {
		active(to) {
			if (to) {
				this.start();
			} else {
				this.stop();
			}
		},
		devices() {
			// Reconnect automatically when a missing camera shows up again
			if (this.active && (this.status === 'disconnected' || this.status === 'idle' || (this.status === 'error' && this.errorCode === 'notFound'))) {
				if (resolveDevice(this.tile)) {
					this.start();
				}
			}
		}
	}
}
</script>
