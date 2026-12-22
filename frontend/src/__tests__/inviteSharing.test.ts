import {
  canShareSecureInvite,
  tripCodeShareMessage,
  tripInviteShareMessage,
} from '../inviteSharing';


const trip = {
  owner_id: 'owner-1',
  admin_ids: ['owner-1', 'admin-1'],
  user_ids: ['owner-1', 'admin-1', 'member-1'],
};

it('allows every actual trip member to use secure sharing when the rollout flag is enabled', () => {
  expect(canShareSecureInvite(trip, 'owner-1', true)).toBe(true);
  expect(canShareSecureInvite(trip, 'admin-1', true)).toBe(true);
  expect(canShareSecureInvite(trip, 'member-1', true)).toBe(true);
  expect(canShareSecureInvite(trip, 'outsider-1', true)).toBe(false);
  expect(canShareSecureInvite(trip, 'owner-1', false)).toBe(false);
});

it('requires membership to share, including for application admins', () => {
  expect(canShareSecureInvite(trip, 'operator', true, true)).toBe(false);
  expect(canShareSecureInvite(trip, 'member-1', true, true)).toBe(true);
  expect(canShareSecureInvite(trip, undefined, false, true)).toBe(false);
});

it('builds the exact secure invitation message ending with the APK download link', () => {
  const url = `https://tripsplitter-web.vercel.app/invite/${'a'.repeat(43)}`;
  expect(tripInviteShareMessage('Coast trip', 'ABC123', url)).toBe(
    `You have been invited to join the group "Coast trip" on Splitora.\n\n`
    + `Open the invitation link:\n${url}\n\n`
    + 'Group code: ABC123\n'
    + 'You can also enter this code in Splitora to join manually.\n\n'
    + 'Download the latest Splitora APK for Android:\n'
    + 'https://tripsplitter-web.vercel.app/download/android',
  );
});

it('builds the exact code fallback with the Android-only APK download', () => {
  expect(tripCodeShareMessage('Coast trip', 'ABC123')).toBe(
    'You have been invited to join the group "Coast trip" on Splitora.\n\n'
    + 'Group code: ABC123\n'
    + 'Enter this code in Splitora to join the group.\n\n'
    + 'Download the latest Splitora APK for Android:\n'
    + 'https://tripsplitter-web.vercel.app/download/android',
  );
});
