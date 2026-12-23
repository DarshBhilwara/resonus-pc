/** React Native Web's Switch has a knob colour of its own for "on" (teal), and
 *  the app only names one colour, as phones do: it is used for both. */
import { forwardRef } from 'react';
import type { SwitchProps, View } from 'react-native';
// @ts-expect-error -- no types for the inner file
import WebSwitch from 'react-native-web/dist/exports/Switch';

export default forwardRef<View, SwitchProps>(function Switch(props, ref) {
  return <WebSwitch ref={ref} activeThumbColor={props.thumbColor} {...props} />;
});
