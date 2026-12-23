/** Everything the desktop draws over the app, in one place. */
import { ContextMenu } from './ContextMenu';
import { MiniWindow } from './mini';
import { QuickSearch } from './QuickSearch';
import { SidePanel } from './SidePanel';

export function DesktopOverlays() {
  return (
    <>
      <SidePanel />
      <ContextMenu />
      <QuickSearch />
      <MiniWindow />
    </>
  );
}
