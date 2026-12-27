import React from 'react';
import Head from 'expo-router/head';
import T from './T';
import { Card, Screen } from './ui';
import LegalLinks from './LegalLinks';
import { COMMUNITY_TERMS_VERSION, SUPPORT_EMAIL } from './communitySafety';

type Section = { title: string; text: string };
type Props = { title: string; sections: Section[]; updatedDate?: string };

export default function LegalPage({ title, sections, updatedDate = COMMUNITY_TERMS_VERSION }: Props) {
  return (
    <Screen edges={['left', 'right', 'bottom']} testID={`legal-page-${title}`}>
      <Head><title>{title} · Splitora</title></Head>
      <T variant="h1">{title}</T>
      <T muted variant="caption">Splitora · Updated {updatedDate}</T>
      {sections.map((section) => (
        <Card key={section.title}>
          <T variant="h3">{section.title}</T>
          <T selectable style={{ marginTop: 8, lineHeight: 24 }}>{section.text}</T>
        </Card>
      ))}
      <T selectable>Contact {SUPPORT_EMAIL}</T>
      <LegalLinks />
    </Screen>
  );
}
