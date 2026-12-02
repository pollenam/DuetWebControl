<template>
	<webcam-app-panel></webcam-app-panel>
</template>

<script>
'use strict'

import { registerRoute } from '..'
import store from '@/store'

export default {
	install() {
		// Register a route via Job -> Webcam APP (USB cameras of this computer).
		// Independent of the legacy webcam: it only depends on its own on/off setting.
		registerRoute(this, {
			Job: {
				WebcamApp: {
					icon: 'mdi-video',
					caption: 'menu.job.webcamApp',
					path: '/Job/WebcamApp',
					condition: () => store.state.settings.webcamApp.enabled !== false
				}
			}
		});
	}
}
</script>
