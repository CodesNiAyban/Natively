import type { AudioPreferences } from '../../electron/services/SettingsManager';

export function loadAudioPreferences(): Promise<AudioPreferences> {
    const inputDeviceId = localStorage.getItem('preferredInputDeviceId');
    const outputDeviceId = localStorage.getItem('preferredOutputDeviceId');
    const useExperimentalSck = localStorage.getItem('useExperimentalSckBackend');
    if (inputDeviceId === null && outputDeviceId === null && useExperimentalSck === null) {
        return window.electronAPI.getAudioPreferences();
    }
    return window.electronAPI.getAudioPreferences({
        inputDeviceId,
        outputDeviceId,
        useExperimentalSck: useExperimentalSck === 'true',
    });
}
