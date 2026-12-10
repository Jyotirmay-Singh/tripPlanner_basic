import React from 'react';
import Screen, { type ScreenProps } from './Screen';

type Props = Omit<ScreenProps, 'edges'>;

export default function TabScreen(props: Props) {
  // The navigator reserves the footer and its bottom safe area below the tab screen.
  return <Screen {...props} edges={['top', 'left', 'right']} />;
}
