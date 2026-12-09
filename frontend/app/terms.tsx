import React from 'react';
import LegalPage from '../src/LegalPage';

export default function TermsPage() {
  return <LegalPage title="Terms and community rules" sections={[
    { title: 'Account use', text: 'Use a Gmail account you control. Keep your credentials secure and contact support if you need help with your account.' },
    { title: 'Shared records and payments', text: 'Use accurate expense, allocation and payment information and review the group currency and whole-unit rounding policy. UPI handoff uses your selected external payment application. Payment reporting and recipient confirmation record the participants’ statements. Your group should resolve discrepancies using the retained financial evidence and review tools.' },
    { title: 'Content you share', text: 'Share content you have permission to use. Obtain permission before sharing another person’s contact or sensitive information. Group participants and application administrators can access content within their authorized roles. You allow Splitora to store, display and process shared content to operate the service, produce requested reports and address safety complaints.' },
    { title: 'Prohibited behaviour', text: 'Harassment, threats, bullying, child sexual exploitation, sexual abuse material, unlawful content, hateful abuse, scams, impersonation, spam and exposure of another person’s private information are prohibited. Use age-appropriate language and images. Report objectionable messages, receipts or users through the in-app reporting controls or teamsplitora@gmail.com.' },
    { title: 'Reporting, blocking and moderation', text: 'You can report content and users and block a person’s chat interaction. Reports are reviewed by the application administrator. Moderation can remove content or suspend community posting. Financial records retain their reconciliation purpose. Contact teamsplitora@gmail.com to appeal a moderation decision.' },
    { title: 'Deletion and retained records', text: 'Review the Privacy policy and Account deletion page for account removal, retained shared records and ownership verification. Group financial evidence supports reconciliation and dispute resolution. Additional personal-data redaction requests can be made through support.' },
    { title: 'Service operation and contact', text: 'Splitora is offered free of charge with an ad-free launch. Network availability, provider availability and device settings affect synchronization, delivery and external payment handoff. Review server-confirmed records when resolving a discrepancy. Contact teamsplitora@gmail.com for support and privacy requests.' },
  ]} />;
}
