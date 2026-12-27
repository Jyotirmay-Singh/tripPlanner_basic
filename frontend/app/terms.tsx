import React from 'react';
import LegalPage from '../src/LegalPage';
import { SUPPORT_EMAIL } from '../src/communitySafety';

const TERMS_UPDATED_DATE = '27 December 2026';

const sections = [
  {
    title: 'Account use',
    text: [
      'These Terms and community rules apply to the Splitora Android app and its companion website. Use an eligible Gmail account you control and keep your sign-in details secure.',
      'Children, including those under 13, can use their own eligible Gmail account where permitted, with a parent or guardian involved when required. Families can also add children to a trip roster without creating accounts for them.',
    ].join('\n\n'),
  },
  {
    title: 'Shared records and payments',
    text: [
      'Keep expense, split and payment records accurate. Each trip has an official currency. Review that currency and the balances shown in whole currency units.',
      'If you pay by UPI, you complete the transfer in an external payment app. Splitora records what participants report or confirm about a payment. If you find a discrepancy, review the group’s confirmed records and use the available review tools.',
    ].join('\n\n'),
  },
  {
    title: 'Content you share',
    text: [
      'Share content you have permission to use. Get permission before sharing another person’s contact details or other sensitive information. People in your trip can view shared records and content according to their permissions.',
      'When you share content, you allow Splitora to store, display and process it to provide the service, create reports you request and respond to safety concerns.',
    ].join('\n\n'),
  },
  {
    title: 'Prohibited behaviour',
    text: [
      'Keep messages and images appropriate for participants of all ages. Splitora prohibits harassment, threats, bullying, hateful abuse, scams, impersonation, spam and sharing another person’s private information without permission.',
      'Child sexual exploitation, sexual abuse material and other unlawful content are prohibited.',
    ].join('\n\n'),
  },
  {
    title: 'Reporting and appeals',
    text: [
      'Use the in-app options to report chat messages or their senders. You can also report receipts and payment proof you can view.',
      `Splitora reviews reports and may hide or remove content or restrict community features such as posting. Email ${SUPPORT_EMAIL} to report a concern or appeal a decision.`,
    ].join('\n\n'),
  },
  {
    title: 'Retained records',
    text: [
      'Choose Delete Account in your profile to start account deletion. Some shared financial records may remain after deletion for reconciliation or dispute resolution.',
      'The Privacy Policy explains how Splitora handles retained information and how to ask for a review or redaction of personal information in shared records.',
    ].join('\n\n'),
  },
  {
    title: 'Service operation and contact',
    text: [
      'Splitora is currently free to use and ad-free. Your network, device settings and service providers can affect syncing, notifications and opening a payment app.',
      `Contact ${SUPPORT_EMAIL} for account help or questions about these Terms.`,
    ].join('\n\n'),
  },
];

export default function TermsPage() {
  return <LegalPage title="Terms and community rules" updatedDate={TERMS_UPDATED_DATE} sections={sections} />;
}
