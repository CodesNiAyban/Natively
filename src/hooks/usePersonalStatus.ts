import { useEffect, useState } from 'react';
import type { PersonalStatus } from '../../electron/personalContext/types';

export function usePersonalStatus(): PersonalStatus | undefined {
    const [status, setStatus] = useState<PersonalStatus>();
    useEffect(() => {
        const api = window.electronAPI?.personalIntelligence;
        if (!api) return;
        let mounted = true;
        let receivedEvent = false;
        const unsubscribe = api.onStatus(next => {
            receivedEvent = true;
            setStatus(next);
        });
        void api.status().then(initial => {
            if (mounted && !receivedEvent) setStatus(initial);
        }).catch(() => {});
        return () => {
            mounted = false;
            unsubscribe();
        };
    }, []);
    return status;
}
