<template>
	<v-card outlined>
		<v-card-title class="pb-0">
			{{ $t('panel.settingsWebcamApp.caption') }}
		</v-card-title>

		<v-card-text>
			<v-row :dense="$vuetify.breakpoint.mobile">
				<v-col cols="12">
					<v-switch v-model="enabled" :label="$t('panel.settingsWebcamApp.enabled')" :hint="$t('panel.settingsWebcamApp.hint')" persistent-hint></v-switch>
				</v-col>
			</v-row>
		</v-card-text>
	</v-card>
</template>

<script>
'use strict'

import { mapState, mapMutations } from 'vuex'

export default {
	computed: {
		...mapState(['settings']),
		enabled: {
			get() { return this.settings.webcamApp.enabled !== false; },
			set(value) { this.update({ webcamApp: { enabled: value } }); }
		}
	},
	methods: mapMutations('settings', ['update'])
}
</script>
