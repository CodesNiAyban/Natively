/**
 * Converts an Electron Accelerator string to an array of keys for the frontend.
 * CommandOrControl uses Command on macOS and Ctrl on Windows and Linux.
 */
export function acceleratorToKeys(
    accelerator: string,
    platform = typeof navigator === 'undefined' ? '' : navigator.platform,
): string[] {
    if (!accelerator) return [];

    const parts = accelerator.split('+');
    return parts.map(part => {
        switch (part.toLowerCase()) {
            case 'commandorcontrol':
            case 'cmdorctrl':
                return /^mac/i.test(platform) ? '⌘' : 'Ctrl';
            case 'cmd':
            case 'command':
            case 'meta':
                return '⌘';
            case 'control':
            case 'ctrl':
                return '⌃';
            case 'alt':
            case 'option':
                return '⌥';
            case 'shift':
                return '⇧';
            case 'up':
            case 'arrowup':
                return '↑';
            case 'down':
            case 'arrowdown':
                return '↓';
            case 'left':
            case 'arrowleft':
                return '←';
            case 'right':
            case 'arrowright':
                return '→';
            default:
                // Capitalize first letter for consistency
                return part.length === 1 ? part.toUpperCase() : part;
        }
    });
}

/**
 * Converts an array of keys from the frontend to an Electron Accelerator string.
 * Example: ["Meta", "Shift", "Space"] -> "CommandOrControl+Shift+Space"
 */
export function keysToAccelerator(keys: string[]): string {
    const modifiers: string[] = [];
    let mainKey = '';

    keys.forEach(key => {
        switch (key.toLowerCase()) {
            case 'meta':
            case 'command':
            case 'cmd':
            case '⌘':
                modifiers.push('CommandOrControl');
                break;
            case 'control':
            case 'ctrl':
            case '⌃':
                modifiers.push('Control');
                break;
            case 'alt':
            case 'option':
            case '⌥':
                modifiers.push('Alt');
                break;
            case 'shift':
            case '⇧':
                modifiers.push('Shift');
                break;
            case 'arrowup':
            case 'up':
            case '↑':
                mainKey = 'Up';
                break;
            case 'arrowdown':
            case 'down':
            case '↓':
                mainKey = 'Down';
                break;
            case 'arrowleft':
            case 'left':
            case '←':
                mainKey = 'Left';
                break;
            case 'arrowright':
            case 'right':
            case '→':
                mainKey = 'Right';
                break;
            default:
                mainKey = key.toUpperCase();
        }
    });

    // Electron expects modifiers first
    return [...modifiers, mainKey].filter(Boolean).join('+');
}
