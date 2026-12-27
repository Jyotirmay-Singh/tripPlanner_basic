import React from 'react';
import LegalPage from '../src/LegalPage';
import { SUPPORT_EMAIL } from '../src/communitySafety';

const PRIVACY_POLICY_DATE = '13 December 2026';

const sections = [
  {
    title: 'Who operates this service',
    text: [
      'Splitora is an expense-sharing app for tracking shared costs, communicating with your group and creating financial reports. This policy applies to the Splitora Android app and its companion website.',
      'Children, including those under 13, can use their own eligible Gmail account where permitted, with a parent or guardian involved when required. Families can also add children to a trip roster without creating accounts for them.',
      `This policy took effect on ${PRIVACY_POLICY_DATE}. Contact ${SUPPORT_EMAIL} with privacy, safety or account questions.`,
    ].join('\n\n'),
  },
  {
    title: 'Information you provide',
    text: [
      'We process your name, Gmail address, account identifier, password hash and verification status to provide your account. You can also provide a mobile number and UPI address.',
      'We store group membership, member and family names, expenses, currencies, allocations and payment records. We also store receipt photos, group messages and other content you share in the app.',
    ].join('\n\n'),
  },
  {
    title: 'How information is used and shared',
    text: [
      'Splitora uses information for expense tracking, group management, financial calculations, reports, account security and customer support. We also use information to resolve disputes, investigate misuse and respond to safety reports.',
      'Group participants can see records shared with their group according to their permissions. These can include expenses, payments, messages, names and email addresses added to the group roster. Depending on your sharing settings, eligible group participants may see your mobile number or UPI address for communication or payments.',
      'When you export a report or share content outside Splitora, you choose who receives it.',
    ].join('\n\n'),
  },
  {
    title: 'Service providers',
    text: [
      'Splitora uses service providers for specific features. They may process information needed to provide those services.',
      'Google provides Google sign-in. EmailJS and its connected Gmail service process account verification and recovery emails. Render hosts the backend, MongoDB Atlas hosts app data, and Vercel hosts the website.',
      'Expo and Firebase support Android push notifications and device registration. Frankfurter provides reference exchange rates using currency and date requests.',
    ].join('\n\n'),
  },
  {
    title: 'Device permissions and storage',
    text: [
      'When you attach a receipt, the system photo picker lets you choose which image to share. Android 7–12 uses a system folder picker to save a receipt. Android 13 and later save receipts through the system media library.',
      'Notifications are optional. Depending on your settings, they may show group names, participant names or expense and payment amounts on your lock screen. You can manage notification permissions in your device settings.',
      'On Android, Splitora stores encrypted offline copies and pending actions for your account. Confirmed copies expire after 30 days. Unresolved actions remain available for review and retry, including when you sign out and return to the same account.',
    ].join('\n\n'),
  },
  {
    title: 'Data retention and account deletion',
    text: [
      'Splitora retains information as needed to provide the service, use it for the purposes described in this policy and meet applicable legal requirements.',
      'When account deletion is complete, Splitora removes your login credentials, direct account contact details, device registrations and authentication tokens, subject to applicable retention requirements.',
      'Some shared records may remain after account deletion for financial reconciliation, dispute resolution, fraud prevention or legal obligations. These can include group and member names, expenses, allocations, payment records, receipts and chat text with account attribution removed.',
      'Resolved safety reports have a 90-day retention period. Open reports are retained until review and resolution. You can ask Splitora to review or redact personal information in retained group records.',
    ].join('\n\n'),
  },
  {
    title: 'Your choices and requests',
    text: [
      'You can change optional contact details and notification settings. To start account deletion, choose Delete Account in your profile or use the Account Deletion page on the Splitora website to send a request by email. Some accounts require group or balance steps before deletion can be completed.',
      `For privacy requests or complaints about your account, email ${SUPPORT_EMAIL} from your registered Gmail address. You can request access to or correction of your information, ask about earlier account review records or appeal an account decision. Splitora may verify your identity before responding in accordance with applicable law.`,
      'Parents and guardians can contact Splitora to ask about a child’s information or request a correction or deletion. Splitora may verify their identity and authority to act for the child.',
    ].join('\n\n'),
  },
  {
    title: 'Security and changes',
    text: [
      'Splitora uses HTTPS, password hashing, secure storage for Android session credentials and access controls to help protect your information. Electronic storage and transmission carry some risk.',
      'Splitora may update this policy when its features, data practices or applicable laws change. We will publish the revised policy on the website with its updated date. Where required, we will notify you of material changes and ask for consent again.',
    ].join('\n\n'),
  },
];

export default function PrivacyPage() {
  return <LegalPage title="Privacy policy" updatedDate={PRIVACY_POLICY_DATE} sections={sections} />;
}
