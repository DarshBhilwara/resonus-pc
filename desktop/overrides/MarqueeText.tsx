/**
 * Titles that scroll when they do not fit (src/components/MarqueeText.tsx), for
 * the desktop: a pixel at a time, twice when the song starts and again while the
 * mouse is over it. Going on for the whole song kept the window repainting for
 * as long as music played.
 */
import { createElement, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { keyframes } from './motion';

/** Gap between the end of the text and the copy chasing it. */
const GAP = 48;
/** Scrolling speed (px/s). */
const SPEED = 30;
/** Wait before each pass. */
const PAUSE_MS = 2500;
const PASSES = 2;

export function MarqueeText({
  text,
  style,
  enabled = true,
}: {
  text: string;
  style?: StyleProp<TextStyle>;
  /** With false it never scrolls: long text is truncated with ellipsis. */
  enabled?: boolean;
}) {
  const measurer = useRef<HTMLElement | null>(null);
  const [boxW, setBoxW] = useState(0);
  const [textW, setTextW] = useState(0);
  // Counts up to start the passes over: the element is made anew.
  const [run, setRun] = useState(0);
  const [hover, setHover] = useState(false);

  useLayoutEffect(() => {
    // Not the bounding box: the full player is scaled while it opens.
    setTextW(measurer.current?.offsetWidth ?? 0);
    setRun((n) => n + 1);
  }, [text]);

  const overflows = enabled && boxW > 0 && textW > boxW + 1;
  const distance = Math.round(textW + GAP);
  const total = PAUSE_MS + (distance / SPEED) * 1000;
  const from = ((PAUSE_MS / total) * 100).toFixed(2);

  return (
    <View style={styles.hug} onLayout={(e) => setBoxW(e.nativeEvent.layout.width)}>
      {createElement(
        'div',
        {
          ref: measurer,
          'aria-hidden': true,
          style: { position: 'absolute', visibility: 'hidden', whiteSpace: 'nowrap', pointerEvents: 'none' },
        },
        <Text style={style}>{text}</Text>,
      )}
      {overflows ? (
        createElement(
          'div',
          {
            // Asks for the text's own width, so the box can grow again after a
            // shorter title: held to the old width it stayed cut off for good.
            style: { overflow: 'hidden', width: textW, maxWidth: '100%' },
            onMouseEnter: () => {
              setHover(true);
              setRun((n) => n + 1);
            },
            onMouseLeave: () => setHover(false),
          },
          createElement(
            'div',
            {
              key: run,
              style: {
                display: 'flex',
                flexDirection: 'row',
                width: 'max-content',
                whiteSpace: 'nowrap',
                animation: `${keyframes(
                  `resonus-marquee-${distance}`,
                  `0%, ${from}% {transform: translateX(0); animation-timing-function: steps(${distance})} 100% {transform: translateX(-${distance}px)}`,
                )} ${total}ms linear ${hover ? 'infinite' : PASSES}`,
              },
            },
            <Text style={style}>{text}</Text>,
            <Text style={[style, { paddingLeft: GAP }]}>{text}</Text>,
          ),
        )
      ) : (
        <Text numberOfLines={1} style={style}>
          {text}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Hugs the content without exceeding the space.
  hug: { alignSelf: 'flex-start', maxWidth: '100%' },
});
