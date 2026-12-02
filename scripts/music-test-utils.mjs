import path from 'node:path'
import { bundleEngine } from './bundle-engine.mjs'

/** Bundle the same production adapters/state engine; test fixtures are explicitly opt-in. */
export async function loadMusicEngine(directory, fixtures = false) {
  return bundleEngine(path.join(directory, 'music-api-engine.cjs'), `
    export * from './src/main/video/ffmpeg';
    export {MusicRegistry} from './src/main/providers/music-registry';
    export {saveGeneratedAudio} from './src/main/generated-audio';
    export {JobManager} from './tests/fixtures/v31/main/jobs';
    export {SettingsStore} from './tests/fixtures/v31/main/storage/settings';
    export {ProjectStore} from './tests/fixtures/v31/main/storage/projects';
    export {LibraryStore} from './tests/fixtures/v31/main/storage/library';
    export {defaultMusicDraft} from './src/shared/music-capabilities';
    export {aceStepAddressSchema} from './src/shared/music-schemas';
    ${fixtures ? "export {startAceStepFixture} from './tests/fixtures/acestep-server';" : ''}
  `)
}
