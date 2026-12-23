// The one thing the desktop uses of react-dom, which ships no types here.
declare module 'react-dom' {
  export function createPortal(children: import('react').ReactNode, container: Element): import('react').JSX.Element;
}
