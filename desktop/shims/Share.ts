/** "Share" on a desktop: there is no share sheet, so the text goes to the
 *  clipboard and a toast says so. */
import type { ShareContent } from 'react-native';

export default class Share {
  static sharedAction = 'sharedAction';
  static dismissedAction = 'dismissedAction';
  static async share(content: ShareContent) {
    const c = content as { message?: string; url?: string };
    await navigator.clipboard.writeText([c.message, c.url].filter(Boolean).join(' '));
    const { useToast } = require('@/store/toast') as typeof import('@/store/toast');
    const { tg } = require('@/i18n') as typeof import('@/i18n');
    useToast.getState().show(tg('Copied, ready to paste'));
    return { action: Share.sharedAction };
  }
}
