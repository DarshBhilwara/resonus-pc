/** React Native Web's `useWindowDimensions`, with the side panel's width for
 *  what is drawn inside it (see runtime/panelSize.ts). */
import { useContext, useEffect, useState } from 'react';
import { Dimensions, type ScaledSize } from 'react-native';

import { InPanel, PANEL_WIDTH } from '../runtime/panelSize';

export default function useWindowDimensions(): ScaledSize {
  const [dims, setDims] = useState(() => Dimensions.get('window'));
  useEffect(() => {
    const sub = Dimensions.addEventListener('change', ({ window }) => setDims(window));
    setDims(Dimensions.get('window'));
    return () => sub.remove();
  }, []);
  return useContext(InPanel) ? { ...dims, width: PANEL_WIDTH } : dims;
}
