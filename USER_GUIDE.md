# 🧳 Splitora — User Guide

A simple, multi-user mobile app to track shared expenses, split costs fairly between individuals and families, and settle balances when ready.

This guide describes the reviewed application source. Available features depend on the installed
build and deployed service. See the [launch handoff](docs/PLAY_STORE_LAUNCH.md) for published
versions, dated results and remaining requirements. As of 20 November 2026, Google Play
publication is pending; this documentation update does not change the installed application.
Native Google sign-in and Android notifications require a configured standalone build.

The updated source lets people use groups without declaring an age group, obtaining guardian
approval, or accepting Terms. Installed public APKs get the new online behavior once the updated
API is live. Test builds with their own review screens need a client update to remove those screens.
See the [community access update](docs/APP_FEATURE_INVENTORY.md#community-access-update).

---

## 1. Getting Started

### 1.1 Create an account
1. Open the app → **Create an account** at the bottom of the sign-in screen.
2. Enter:
   - **Your name** (e.g. *Riddhi*)
   - **Gmail address** (used for login, verification, and password recovery). Tap **ⓘ** next to **Email** to see which addresses are accepted.
   - **Password** (at least 9 characters), entered twice for confirmation
3. Tap **Create account** to sign in.
4. Alternatively, choose **Continue with Google**. A new Google user creates a local password once before entering the app.
5. New accounts are offered an optional **mobile number**. Choose a country and enter or paste
   an international number, then tap **Save and continue** or **Not now**.
6. New accounts are then offered optional **UPI ID** setup. Enter an ID such as `name@bank`, or tap
   **Skip for now**. If you opened an invite, every setup step preserves that invitation. New Google
   users complete the required local password before the optional mobile and UPI setup.

### 1.2 Sign in (next time)
- Sign in with **Google**, or use your remembered Gmail address and **password**.
- Tap **Switch** if you want to sign in as a different user.
- If you enter a non-Gmail address, the **Email** field shows the Gmail requirement after you tap **Sign in**.
- If sign-in says **Could not connect to Splitora**, try again or switch networks.
- If email delivery is enabled, tap **Forgot password?** to receive a single-use reset link.
- If you have not saved a mobile number, each explicit sign-in offers the optional mobile step again.
  **Not now** skips it only for that signed-in session. Reopening the app with a restored session does
  not interrupt you with the prompt.
- In Android builds that include this storage update, an account verified online can restore its
  identity during a temporary server outage while its existing token is valid (up to 30 days from
  sign-in). The update moves an existing Android token into secure device storage without requiring
  a new login. If this is the first launch after updating, or the token has expired, connect to the
  server to finish restoring or sign in. After opening a group successfully online, you can reopen its
  saved roster, expenses, confirmed balances, spend summary, and recorded-payment history on Android
  in airplane mode. Dashboard, Groups, and the Add picker can show their saved lists. A small
  dismissible offline notice explains available features when tapped. Amounts and payment
  suggestions remain the last server-confirmed values.
  If a view was never saved completely, it shows an offline or reconnecting notice with **Retry**;
  unknown balances remain blank. Dashboard, Groups, the group picker, group details and Settle Up
  retry interrupted reads while the page is open and when the connection returns. Existing saved
  data stays visible, and confirmed access errors still require signing in or restoring access.
  Reconnect and open the view to refresh it. Saved confirmed copies can be removed
  after 30 days. A group copy needed for an unresolved local action is retained. Reopen the group
  online to refresh its copy.
- **Android offline saves (in compatible standalone builds):** open the
  group and Settle Up online before leaving coverage so their details and sync support are saved.
  In the saved Add Expense form, enter an expense or refund in the group's currency, choose the
  payer and split, and tap **Save on device**. It appears as **Pending sync** and survives reopening
  the app. Eligible receivers and admins can also **Record payment** against a saved suggestion
  after money has already been exchanged. When the server becomes reachable while the app is
  running, or you reopen the app online, these saved entries sync automatically to the same group.
  Confirmed totals, budgets, and payment suggestions change only after server acceptance.
  A budget or membership conflict remains saved under **Needs review**. A foreign-currency amount
  stays in its original currency with **Conversion review needed** until you approve a server quote
  after reconnecting. Receipt upload is available through **Edit Transaction** after sync.
  New groups, membership changes, and UPI payments require a connection. Web and iOS keep sanitized
confirmed group reads in memory for the current signed-in session so a temporary interruption does
not erase them. Reloading or closing the app, signing out, or switching accounts clears these copies;
a connection is needed to load them again. Web/iOS financial changes still require a connection.
See the launch handoff for dated build acceptance; an installed
APK retains its own capabilities until updated. Final Play acceptance remains pending.
- Android automatic backup is disabled for this app's local financial cache. If any build has
  pending actions, avoid uninstalling the app or clearing its storage before they sync. Uninstall,
  storage clearing, or an unrecoverable encryption-key loss can remove those unsynced actions. If
  the app says saved data cannot be read, keep the installation and ask for support before resetting it.

### 1.3 Dark mode & sign out
- Bottom-tab **Profile** → toggle **Dark mode**.
- Choose **Sign out** in Profile. If this device has pending actions, the confirmation warns that
  they stay on this device for the same account and cannot sync until it signs in again. Switching
  accounts does not expose those actions to the new account.

### 1.4 Mobile number
- Open **Profile** from the account avatar, then choose **Mobile number** to add or change it. The
  country picker searches by country name, ISO code, or dial code; pasting a complete `+` number
  switches to its country automatically. Saved numbers are normalized internationally.
- People whose app accounts are linked to the same group can see the full number in that group's
  **Members** tab. It is not shown in public invitations, group-list cards, PDF/XLSX reports, audit
  logs, or other exports. Group admins cannot enter a number for somebody else.
- Tap a saved number in **Members** to choose **Call** or **Copy number**. Calling depends on the
  device; the app reports unsupported calling and clipboard failures explicitly.
- You can remove your number from Profile after confirmation. It disappears from all shared groups;
  the next explicit sign-in offers setup again. There is no SMS/OTP verification or “unverified”
  badge in this release.
- The same number may be used by accounts that do not share a group. If another linked person in one
  of your groups already uses it, the whole save/join is rejected and the app names the affected group
  and member; your previous profile value remains unchanged.

### 1.5 Payment details (UPI)
- Open **Profile** from the account avatar, then choose **Payment details** to add or change your
  UPI ID. A saved ID can also be removed after confirmation.
- Returning sign-ins and restored sessions are not prompted automatically, even when no UPI ID is
  saved. Use Profile whenever you want to configure one later.
- Splitora validates the address format but does not verify that you own it. Splitora
  never requests your UPI PIN, bank password, or a QR upload.

### 1.6 Delete your account
- Open **Profile → Delete Account**, type **delete**, and tap **Delete Account** in the confirmation
  dialog. If deletion is blocked, the dialog explains what to resolve. If you have unsettled group
  balances, acknowledge that those balances may remain and tap **Delete Account** again.
- You can also request deletion from the Splitora website at /account-deletion. Email
  **teamsplitora@gmail.com** from your registered Gmail address so Support can verify ownership.
  If you keep any unsettled groups, tell Support you understand those balances may remain.
  Keep passwords, UPI PINs, and identity documents out of your email.
- Account deletion permanently removes the login, password, Gmail, mobile and UPI profile, devices,
  tokens, pending join requests, live roster links, and copied personal delivery/account references.
  Kept groups retain their names, member names and stable IDs, transactions, balances, payments, and
  reports. Your retained chat text appears under **Deleted user**. Terminal payment history drops
  UPI snapshots and live account references while keeping amounts, statuses, dates, and transaction
  references.
- Registering the same Gmail later creates a completely new account. It does not restore access to
  retained groups or reconnect an old member row; use the normal invitation and approval flow to
  reclaim an identity.

### 1.7 Community safety
- When account review is enabled, open **Profile → Community safety** for guardian requests and
  controls.
  **Privacy**, **Terms**, and **Support** are available from Profile and sign-in.
- Saving an optional mobile number or UPI ID lets authorized group members use it for contact or
  payments. A value hidden by the previous policy stays private until you save it again.
- Splitora reviews reports. Contact **teamsplitora@gmail.com** for safety help or
  an appeal. Do not include passwords or payment credentials in a report.

---

## 2. Bottom-Tab Navigation

| Tab | Purpose |
|---|---|
| 🏠 **Home** | Your two most recently active groups + your net position in your most-used group currency |
| 💼 **Groups** | All groups you've created or joined, most recently active first |
| 📊 **Reports** | One-tap XLSX or PDF download per group |

Open **Profile** from the header avatar to manage your account, preferences, and payment details.

---

## 3. Groups

The **Home** tab shows your signed **Net position** in the official currency used by the most groups
you belong to, including settled groups. Ties are resolved by the most recent group activity, then
alphabetically by currency code. A positive amount means you're owed money and a negative amount
means you owe money. The total number of groups appears below the balance. With no groups, the card
shows **INR 0**. When you join or create your first group, it shows that group's official currency.

If your groups use multiple official currencies, tap **View more currencies** under the group count
to see the other totals in their own currencies. **You owe** appears first, followed by **You’re owed**
and any **Zero net** currencies. Within each section, the most recent activity of a group with a
balance comes first, followed by alphabetical currency code for ties. Fully settled currencies use
their most recent group activity. Tap a currency to see its individual group balances. Saved offline
views use the same layout, and **Create group** and **Join group** stack on narrow screens or when
larger text is enabled.

Below that summary, Home shows the first two groups from the server's activity-ordered list. The
**Groups** tab shows the complete list in the same order. Qualifying activity includes saved expense,
roster/join, payment, and completed-settlement changes made by any participant. Pending or failed
actions, group-setting edits, receipts, chat, role changes, and invite actions do not reorder a group.
Group cards keep the same details and do not show a separate “last updated” label.

On the **Groups** tab, every group card shows your own position for that group:
- **YOU'RE OWED** with a green exact amount when other members collectively owe you;
- **YOU OWE** with a coral exact amount when you owe other members;
- **Settled** when your whole-unit balance is zero.

The amount always uses that group's currency. On narrow Android phones or with larger accessibility
text, the balance moves below the group details so the exact value and navigation chevron stay visible.
Settled groups remain tappable and can still be opened normally.

### 3.1 Create a group
1. **Home → Create group** (or **Groups → New**).
2. Fill in:
   - **Group name** (required) — e.g. *Household expenses*
   - **Start date** and **End date** (DD/MM/YYYY) — both optional; when both are set, the end date must not precede the start date
   - **Budget** (optional) — used for the over-budget warning
   - **Official currency** — INR by default; choose the currency used for every balance, budget,
     settlement, and report in this group. It is locked after creation. Normally create separate
     groups for different reporting currencies (for example, an LKR Sri Lanka group and an NPR Nepal
     group).
     The picker contains the supported currencies. Every budget, expense, allocation, balance, and
     payment uses whole major-currency units regardless of currency; exchange-rate ratios are the
     only decimal values in normal entry. For example, enter `400`, not `400.00`.
   - **Simplify group debts** — enabled by default, directly below Official currency. To use direct
     repayments from the start, turn it off and confirm **Turn off**. The choice is saved when you tap
     **Create group**. The ⓘ beside the title explains how simplification works.
   - **Who are you in this group?** — choose **I'm an individual** (default) or **I'm in a family**.
     If you pick *family*, enter the **family name**, add a row per member (your name is pre-filled on
     the first row), and tap **"This is me"** on your own row. Your login email + account attach to
     that one member; the family itself never has an email of its own.
3. Tap **Create group**. You're taken to the group page; a unique **6-character group code** is generated (e.g. `AX27R9`).

### 3.2 Share & let others join
- Every group has one private invitation link. Tap the six-character code at the top of the group
  page, then choose **Copy link** or **Share link**. The share message includes the link, current
  group code, and Android APK download URL. When secure links are unavailable, choose **Share group code**.
- Owners and admins can choose **Reset link** in the same menu. After confirmation, Splitora issues a
  new link and six-character code. The previous link expires immediately and the previous code stops
  opening this group. Existing members keep their access. Share the replacement with anyone who
  still needs to join. A different group can receive a retired code later.
- On Android, the link opens the Join wizard directly when Splitora is installed. Without the
  app, it stays on a branded page with **Open Splitora**, **Download Android APK**, and
  **Continue on web**. The APK downloads only after a manual tap. After installing it, return to the
  original invitation and open it again so Android can pass the invitation in.
- Signed-in desktop and iOS web users go straight to the join preview. Existing group members land on
  that group's **Summary**; everyone else continues through the normal identity-aware Join wizard.
- Sign-in, registration, Google sign-in, first-time password setup, optional mobile setup, and
  optional UPI setup preserve the invitation. The Join wizard skips manual code entry but still
  performs the identity/approval checks below.
- Build 8 can create secure links once the server rollout flag is enabled, but its installed native
  share sheet still uses the older invite-only wording. The full link + code + Android-download copy
  is live when sharing on web and will reach Android in the next normal APK release.
- Anyone can also use **Home → Join group** and enter a valid six-character code manually.
- The Join wizard checks the existing roster **before** offering to create another profile. Available
  **Individuals** and **Family members** are listed separately; choose your name if the owner or an
  admin already added you.
- **If your signed-in Gmail exactly matches** the saved Gmail for that person, tap
  **Join as [name]** to link immediately. Their member ID, expenses, payments, settlements, and other
  group history stay attached to the same person.
- **If that person has no saved Gmail, or a different Gmail**, tap **Ask to join as [name]**. The
  request waits for an owner or admin to review it in the group's **Members** tab:
  - You **do not have access to the group while the request is pending**. The status screen updates
    automatically, and you may cancel the request or create a new profile instead.
  - An owner/admin can **Approve** or **Reject** the request and may include an optional rejection
    reason. Approval links your account to the existing person; if an old Gmail was saved, your Gmail
    replaces it while the old value remains in the request's audit record.
  - With Android notifications enabled, the owner and group admins get **Join request received**
    and can tap it to open the pending request in **Members**. The requester sees the submission in
    the app.
  - The requester and the other group admins get **Join request approved** or **Join request
    declined**. For the requester, a tap opens the group after approval or the request status after
    a decline. For admins, it opens **Members**. Each alert is one line with the group name. The
    review note is available to the requester on the request status screen.
  - After rejection, you can choose a different person immediately, but must wait **24 hours** before
    requesting the same person again.
- When someone joins directly by code or invite link, including through a matching Gmail claim,
  the owner and group admins get **Member joined** with the group name. A tap opens **Members**.
- If nobody listed is you, tap **None of these is me**, then choose:
  - **New individual** — create your own standalone person and join immediately.
  - **New family** — start a family group and list its members (**list yourself first** — you become
    its first member). The family itself never holds an account or email; each person does.
  Creating either new identity also cancels any pending request you made for that group.

### 3.3 Edit / delete a group
- Inside the group page, the row of action buttons under the header has:
  - **Expense** (+) — add a transaction
  - **Settle Up** — show who owes whom
  - **✏️ pencil** — edit group name, dates, and budget; the official currency remains locked
  - **🗑 trash** — delete a group you own
- To delete a group you own from its group page, complete the payments in **Settle Up** and
  resolve pending payments and financial reviews. A rounding difference counts as settled when
  there is no payment due. If asked to type the group name, capitalization and surrounding spaces
  are ignored.
- A long notification stays visible for reading. Tap **Show more** to read the full message,
  **Show less** to collapse it, or **×** to dismiss it.

---

## 4. Members & Families

A "member" can be **one individual** or **a family group** (the family is split per family-member when sharing costs).

### 4.1 Add a member
1. Open the group → **Members** tab → **Add member or family**.
2. Choose **Individual** or **Family**.
3. For **Family**: enter the family name (e.g. *Sharma*) and add one row per member (e.g. *Arjun, Priya, Rohan*). Each family member can optionally carry **their own email** — see below. A family itself has **no email** — only people do.
4. **Linked email** (optional, individuals only): if you enter an email on an **individual** member, the next time the owner of that email **joins the group via code**, they're automatically linked to that entry. Inside a **family**, the same happens per member via each member's own email. **This is how you avoid counting one person twice.** See §4.3.
5. Tap **Add member**.

> **Emails belong to people, not families.** An email identifies a *person* — a standalone individual
> or **one specific member inside a family**. A family group never has an email of its own. Inside a
> family, each member row has an optional email field. Every email must be a **@gmail.com** address and
> must be **unique across the whole group** — you can't reuse the same email on two members, two
> families, or a member and an individual. When an app user **joins with a Gmail that matches one
> member's email**, their account is linked to **that specific member** — so several members of one
> family can each join with their own account and appear with a **"Linked"** (or **You/Owner/Admin**)
> badge on the Members tab. (Only an admin sets the emails; the app never lets you type someone else's
> account onto a member.) Adding, changing, or linking an email **never** affects any balance, split,
> settlement, payment, or report.

> **Mobile numbers are controlled by the linked app user.** An admin cannot type a number into a
> manual member or family row. Once that person links their account, their current Profile number can
> appear here; removing or changing it in Profile updates every group automatically.

### 4.2 Edit a member
- In the **Members** tab tap the **⋮** on the member row → **Edit member & family details**.
- You can change the name, kind, family members, and each member's email. The **Linked email** field
  appears only for an **individual** — a family has no email of its own, so its members' emails live on
  the member rows instead.
- On the Members tab a family is shown as a card that lists its members **vertically**, each with its
  own email and mobile number when present (missing details simply show nothing) and — for a linked member — an
  **Owner / Admin / You / Linked** badge shown next to **that member's name** (never on the family
  header — admin is always held by a *specific person*, never a whole family).
- A linked standalone person shows the same mobile contact line below their identity. Tap any shown
  number for the shared **Call / Copy number** action sheet.
- **When you change the number of family members**, the app will ask:
  - **"Keep original split"** → past expenses keep their old per-person weight (recommended if those people already paid up).
  - **"Re-split with new members"** → past expenses are recomputed with the new family size.

### 4.3 Avoiding double-counting yourself
**One gmail = one person per group.** A given email can belong to at most one person in a group —
across standalone individuals, family entries, and joined app users.
- If you created the group as **a member of a family** (§3.1 *"This is me"*), your account is already
  attached to that member — there's nothing to reconcile. The group page's **Summary** tab shows a
  **"You" card** confirming which member you are.
- The Join wizard lists every available standalone individual and family member. An exact Gmail
  match links immediately. Choosing a person with no Gmail or a different saved Gmail sends an
  approval request; approval keeps that person's member ID and all financial history unchanged.
- Owners and admins review pending identity requests at the top of the **Members** tab. The review
  shows the requester's account and chosen roster person. Approving attaches the requester's Gmail
  (replacing any saved Gmail); rejecting can include an optional note. Multiple people may request
  the same roster person, but only one can ultimately be linked to it.
- If the exact Gmail match is wrong and the roster entry has **no group history**, choosing
  **This isn't me** before creating a new identity safely removes the unused standalone placeholder.
  For a family member, only the mistaken Gmail is detached—the family member remains. An identity
  with expenses, payments, settlements, or other group history cannot be detached; ask an owner or
  admin to correct the roster instead.
- A user can have only one active join request per group. Creating a new individual/family or joining
  through an exact match cancels that pending request, so the user cannot be counted twice.

### 4.4 Delete a member
- Tap the **🗑 trash** on the member row.
- Only members **without any transactions linked to them** can be deleted. App-user-linked members cannot be deleted (sign-out and let the owner delete the group if needed).
- Duplicate **names** are allowed (the app disambiguates them on screen), but a given **email** can
  be used by only one person in the group — including emails of people who have already joined.

### 4.5 Roles & admins (per person)
- If you manage the group’s members, you can see group role badges and open **⋮ Manage** for a
  member. The **owner** can change roles under **Group role(s)**.
- **Admin is held by a specific person, never a family as a whole.** For a family, the Manage screen
  lists each member; next to any member **whose own account is linked** you'll see **Make admin** /
  **Remove admin** (and **Make owner**). A member with no linked account can't be an admin until they
  join and link it.
- Admins can add and change members and expenses. **Make owner** hands over ownership (you stay an
  admin). None of this affects any balance — roles are about permissions, not money.

### 4.6 Leave a group yourself
- Open the group's **Members** tab and tap **Leave group** under **Your membership**. The card shows
  nonzero balances and the next step if you cannot leave yet. The confirmation shows any ownership transfer.
- A standalone member can leave only when their precise ledger position is exactly zero. A family
  member can leave only when the family total is exactly zero **and every family-member row is
  settled**. A value that merely rounds to zero is not enough, and an unresolved UPI payment blocks
  departure.
- Leaving a multi-person family removes only your aligned name, stable person ID, email, account
  link, and contact claim. If you are the family's only linked app user, you may leave while keeping
  the other non-app people, or explicitly dissolve the whole settled family. Dissolution is hidden
  while another linked app user remains; if you are also the family's only person, dissolution is
  the only departure choice.
- If you own the group, ownership transfers first to the earliest remaining live linked admin, then
  to the earliest remaining linked app user in roster order. If neither exists, use the separate
  group-deletion flow first.
- Historical money remains conserved: old transactions, balances, payments, and reports are kept
  with frozen attribution. Within that group, your chat becomes **Deleted user** and personal
  account/UPI references are removed. After success, the app returns to Groups.

---

## 5. Adding & Managing Transactions

### 5.1 Add an expense (or money back)
1. Group page → **Expense (+)** button (or bottom-tab **Add → pick group**).
2. Enter the **amount in the currency that was actually paid**. **Use a leading minus** (e.g.
   `-500`) for *money coming back to the group* — a refund, reimbursement, cancellation, or offer.
   A negative amount is the exact mirror of an expense: the person who **received** the money is
   debited, and everyone it's split among is credited their share. If the money-back is larger than
   the group's spend so far, a non-blocking note appears (you can still save).
3. Choose the transaction's **currency**. When it differs from the group's official currency:
   - **Reference rate** previews the historical Frankfurter v2 rate for the expense date. On a
     weekend or bank holiday, the preview shows the previous available rate and its actual date.
   - **Manual / card** lets you enter either the bank/card rate or the final charged/refunded amount
     in the group currency (as a positive magnitude; the original minus sign is preserved).
   - Check the original amount, converted amount, rate, effective date, provider/cache status, then
     tap **Use this conversion**. A foreign transaction cannot sync without this confirmation.
   - Money fields accept signed whole numbers only, so a pasted decimal is rejected. A manual
     exchange-rate ratio may still contain decimals, while a manual final amount must be whole.
     Calculated conversions round half-up to a whole unit in the group currency.
   - A same-currency transaction uses rate 1 and never contacts the rate service. On connected
     Android builds, approve the rate in Add Transaction and tap **Save transaction**. If you
     save a foreign expense offline on a compatible Android build, the original amount stays
     **Pending sync** until you approve a server quote after reconnecting. Web and iOS require
     a connection for conversion.
   - The app checks the backend capability before allowing a foreign-currency expense. While it is
     **loading**, the app shows that it is checking. **Enabled** allows quoting and confirmation;
     **disabled** means the rollout switch is off; **unknown** means the server could not be reached
     and offers **Retry**. A temporary refresh failure does not downgrade a capability the server
     already confirmed during the current app session.
4. Write a short **description** (e.g. *Dinner at Leela*).
   For extra detail, tap **Add a note** below the description and enter up to 149 characters.
   Group members can read the note in Splitora, including on the **Expenses** tab. The note stays
   in the app. On Android, a note saved offline appears in the pending transaction until it syncs.
5. Tap the compact **Category** row to choose one of the **30 fixed categories**. **Food** is the default.
   Browse grouped icon tiles or search by a name or familiar term such as **taxi**, **hotel**, or **groceries**.
   Search shows full category names; tapping one selects it and closes the chooser. Closing without a selection keeps the current value and all other form fields. Larger text uses a wrapping list. Categories cannot be added or renamed.
6. Set the **date** (DD-MM-YY).
7. **Paid by** — radio-pick the member who paid.
8. **Split among** — **all members are pre-selected by default**. Uncheck any member you don't want to include.
9. **Who took part (partial family)**: for any **family** you have checked, a *"Who took part?"* row lists its members — uncheck anyone who didn't share this expense (default = everyone). In **Per Person** mode this reduces the family's headcount for that expense: the cost is divided by the total *involved* people and each sharer owes that per-person amount (the unchecked members owe 0, and the family's total shrinks accordingly). In **Per Family** mode the family's flat share is unchanged and is simply split among those who took part.
10. **Split mode** — a three-way selector: **Per Person**, **Per Family**, or **Exact**.
    - **Exact amounts**: assign a specific amount to specific people in the transaction's original
      currency. Families are collapsed with a live subtotal — tap to expand and give each member
      their own amount (or untick anyone to leave them at 0); standalone individuals get an amount
      directly. For a refund, allocations remain positive magnitudes even though the transaction
      total is negative. A **reconciliation bar** shows *Assigned* vs *Remaining* and turns green
      when the amounts add up to the original total's magnitude. **Split remaining equally** fills
      the ticked-but-blank rows for you. **Save stays disabled until the amounts exactly equal the
      total**. The server converts the allocations with the locked rate and distributes any remainder
      whole units deterministically, so their group-currency sum exactly matches the converted total.
11. **Receipt (optional)** — Tap **Attach image** to choose an existing bill picture from your gallery. The system picker opens when you tap the button. The selected image uploads after the transaction is saved and is stored in GridFS. You can also attach or replace it through **Edit Transaction**.
    In the receipt viewer, Android 7–12 offers **Save to folder**, where you choose a destination such as Pictures. Android 13+ offers **Save to gallery**. Storage access stays limited to your selection.
11. Tap **Save transaction**.
12. If the running total now exceeds the group budget, a warning dialog asks you to **Cancel** or **Save anyway**.

On Android, other eligible group members may see **{your group name} added “{description}”** on
their lock screen; when the description is blank, the category is used instead. The notification
does not include the expense amount, split, receipt, or any account contact details.

### 5.2 Edit or delete a transaction
- The **Expenses** tab lists transactions **newest first**, ordered by each transaction's own **date and time**. A transaction with a time sorts by that time; one with only a date sorts by when it was added, so a freshly added expense appears at the top.
- Use **Search expense descriptions** to filter saved and pending transactions as you type.
  The overview folds away while searching, and the search field and match count stay above the
  scrollable results. **Done** hides the keyboard and restores the overview while keeping your
  search; the **×** button clears it. You can also scroll to dismiss the Android keyboard.
- **Expenses** tab → tap any transaction → opens the **Edit Transaction** screen with the same form pre-filled.
- If you can edit the transaction, update its note or clear the field and tap **Save changes** to remove it.
- Converted transactions show the original amount with its currency code in Expenses and category,
  member, and spending-period details, for example **originally LKR 1,000**.

- Converted transactions retain both the original and official-currency values. Editing only the
  description, note, category, payer, receipt, or participants keeps the locked rate and converted amount.
  Changing the original amount, currency, date, or rate mode requires a new approved preview. Use
  **Fetch a new reference rate** only when you intentionally want to reconvert; saved transactions
  are never silently revalued.
- Or use the **🗑** icon on the transaction row for a quick delete.
- Inside the edit screen there's also a red **Delete transaction** button.

### 5.3 Settle or view an expense's shares

Each saved expense has a compact **N/M shares settled** footer and **Settle** or **View shares**.
This count belongs to that expense. A zero group balance does not prove its shares are settled.
Groups without approved expense settlement show that progress is unavailable or not enabled;
pending local transactions keep their synchronization status without a confirmed settlement count.

Open the footer to see each participant's share, confirmed coverage, remaining amount, and status.
An approved personal share remains visible as **Your share settled**, even when other people owe money.
Reports awaiting approval and proposed offsets do not increase the count. Unknown history shows
**Needs review** or **Unavailable** instead of assuming zero. Inferred history is identified separately.

All eligible outgoing shares in your linked family wallet are selected initially. Deselect anyone
you are not paying for, or use **Edit payment amounts** for a partial whole-unit payment. The sheet
names the actual paying person and the people covered. Refunds reverse who owes whom; multiple
receiving wallets have separate payment actions. When a family recipient is not identified, choose
the actual receiving person before reviewing payment.

**Pay [recipient]** reviews the direct expense amount, recipient, people covered, and exact
allocations. UPI review includes the sending amount and any locked conversion. Creating/copying
UPI instructions reserves the selected amounts; returning from another app does not establish
payment or receipt. Report payment sent after sending it. For money already paid, explicitly choose
**Already paid cash** or **Already paid by bank**, then **Report payment**. Receipt needs a receiver
or authorized admin's confirmation. Covered or reserved amounts cannot be paid twice; the sheet
explains their coverage and any unreserved amount still available.

**Use group settlement** is optional. It combines amounts across expenses and may propose offsets.
Review every actual payer/recipient, affected expense, dependent payment, and required approval.
An offset remains a proposal until approved and does not itself reserve shares. Received group
cash can remain credit while expense coverage waits for other receipts or person approvals.
Receiving-family authority does not allow someone to consent for another person. Authorized
reviewers can review receipts and open **Financial review** for corrections or historical questions.

If submission's result is uncertain, use **Check or retry previous submission** before starting
another payment. Financial review shares this recovery. Native devices securely retain the exact
pending request across an app restart; browsers retain it across a reload in the same tab. Recovery
never sends a request or opens a payment app automatically. **Saved progress — last confirmed [time]**
is read-only history; reconnect and refresh before acting. Payments and approvals are never queued
offline. Android saves sanitized progress in its encrypted account-specific store; web/iOS retain
progress only for the current session.

### 5.4 Complete a reviewed payment or offset

In groups with reviewed expense settlement enabled, **Settle Up** opens the same reviewed journey
as an expense sheet. **Continue existing payment / View pending review** returns to durable work.
Keep the paying person, reporting account, receiving person, and covered participants distinct.

For UPI, review the saved recipient, address, exact INR amount, and any conversion before copying
or opening an app. Check the payment app or bank afterward, then choose **Payment sent**,
**I did not pay**, or **Not sure / check payment app**. Missing apps or failed launches keep the
same payment open. A clipboard failure prevents opening the app. Expiry, interruption, copying,
and returning to Splitora never prove that money was received. If an old handoff is uncertain,
check it before paying the same shares again. Changed recipient details require renewed sending
review; money already sent can still be reported against the original evidence.

**Payment sent**, **Already paid cash**, and **Already paid by bank** submit a report for review.
You may add a transaction reference and note. Receivers and admins can also report money, but they
must use a separate approval action afterward. Authorized reviewers see the expense/date, frozen
participants, amount, parties, reporting history, reference, and note. **Confirm received** records
the receipt. **Not received** requires a reason and keeps the claim for review; it does not authorize
another payment. **Resolve claim as not sent** is a separate, authorized, reasoned action.

Approved direct coverage says **Receiver confirmed** or **Confirmed after review**. A ₹40 approval on a
₹100 share leaves ₹60 outstanding and the share partially covered. Simplified payment shows cash
separately from offsets and related expense coverage. Cash may remain credit until every required
receipt and allocation approval completes. Applied coverage removes its duplicate direct route.

Offsets say **No money transferred** and offer share consent rather than receipt or UPI controls.
Every required person approves their own allocations, or an authorized admin records an approval
reason. An unavailable linked approver is surfaced to admins. **Decline this offset** keeps the
proposal unapplied; withdraw it and obtain a new review before reconsidering. Pending offset
proposals do not expire with unreported payments, reserve no shares, and leave direct payment available.

Review requests and outcomes use the existing activity notifications. In-app reviews remain
available when notifications are disabled or delayed. Refreshing, foreground return, and financial
changes update summaries, balances, sheets, history, and review queues. Failed refreshes disable
new actions until live validation succeeds. Private references and UPI details are excluded from
saved progress and notification payloads. These reviewed writes never enter the offline queue.

---

## 6. Group Summary (per-group dashboard)

Open any group and look at the **Summary** tab (default tab):

- **You card** — your member entry + your current net balance (always so you know *who you are* in this group).
- **Budget bar** — green if under, red if over. Shows used / total.
- **Mini-stats** — number of transactions, total refunds (money back to the group).
- **Spending by category** — the donut and legend show **gross spending** from positive transactions only. Unused categories do not appear. A fully refunded category still appears when it has positive spending; a refund-only category appears in **Refunds and net by category**, not as a slice. Gross spending, Refunds, and Net spending are labelled separately. **Tap a slice or legend row** to open that category's breakdown. The category screen reconciles its net total against gross money paid and refunds, ranks positive amounts by payer, and lists source transactions. Category chart scope covers the group; expense description search and trend period/payer controls do not filter it. Category breakdowns belong to the current group and account. Switching groups or accounts hides the previous group while the new view loads; if loading fails, use **Try again**.
- A saved older expense list may show **Category totals need a complete refresh**. Its transactions remain readable, but expense-derived totals are withheld until a complete connected refresh succeeds. Pending expenses never contribute to confirmed chart totals. Exports retain text category labels and their existing financial reconciliation.
- **Top spenders bar chart** — ranks each entity (a standalone individual or a whole family) by how much money they actually **paid/fronted** in this group, biggest first. A small 👤/👥 marker shows individual vs family, and the bar deepens in shade toward the top spender. The header reads e.g. *"₹1,200 spent across 4 entities."*
  - This is **gross spend** — *who paid*, nothing else. It does **not** subtract anyone's share or any settlements, and it ignores the per-person/per-family split mode. Refunds (negative "money back" rows) are **not** subtracted here, so this total can differ from the group's net *Spent* figure at the top of the screen when refunds exist. Members who paid nothing are still listed (at the bottom) so the roster stays complete.
  - **Tap any entity's name or bar** to open its spending history: the expenses that individual or family fronted, each showing the date, category, split mode, the amount fronted, and *their share* of that expense. The running total at the top equals that entity's bar exactly (gross fronted; refunds excluded, so it can differ from the group's net *Spent*). Tapping a row opens that expense to edit it.

---

## 7. Balances & Settle Up

### 7.1 Balances tab
Inside a group, the **Balances** tab shows:
- Each member's **net balance** (positive = others owe them; negative = they owe).
- For each family: the per-person share is shown right under the family total, and the names are listed individually (e.g. *Arjun -₹100, Priya -₹100, Rohan -₹100*). When members took part unevenly, each name reflects **only the expenses that member actually took part in** — a member left out of an expense (unchecked under "Who took part?") owes nothing for it, and the credit from a bill the family paid lands only on the members who shared it. **Settled money drops off**: once a settlement is marked paid, the balances it cleared no longer show — so after settling up, only newer, still-unsettled expenses remain on each member's line. These rows always add up exactly to the family total.
- **Suggested settlements** — a deterministic plan computed by the backend. With debt simplification on, typical groups receive a
  true minimum-payment plan; unusually large or search-heavy groups receive a deterministic simplified
  plan that still conserves every settlement unit. With simplification off, the plan repays original
  expense payers and offsets mutual debts between each pair.
- Every visible balance is a complete, grouped whole-unit value with the group currency's symbol.
  Currency selectors, field labels, accessibility text, APIs, and reports continue to use ISO codes.

### Choose how the group settles

Choose **Simplify group debts** below **Official currency** when creating a group; it starts **on**,
and **Create group** saves the selected mode. The same compact control and confirmation are used
when editing an existing group.

Open the group and tap the **pencil (Edit trip)**. Below **Official currency**, the group owner can
change **Simplify group debts** and tap **Save**. The setting starts **on** for new and existing trips.

- **On:** combine group balances to reduce the number of repayments.
- **Off:** repay original expense payers directly, combining repeated debts and offsetting mutual
  debts between each pair. Families still settle as one wallet. Refunds reverse the corresponding debts.

Turning it off asks for confirmation: “Members will repay the original expense payers, with mutual
debts offset. Turning off debt simplification may increase the number of payments required to settle
the group.” Choose **Keep enabled** to cancel, or **Turn off** and then **Save** to apply it.

For example, Ram pays ₹300 and Rahul pays ₹150 for Ram, Shyam, and Rahul equally. With simplification
off, Rahul pays Ram ₹50, Shyam pays Rahul ₹50, and Shyam pays Ram ₹100. With it on, Shyam pays Ram ₹150.

Switching modes changes repayment routing while keeping expense shares and recorded payments intact.
Completed settlements remain cleared. A partially paid simplified plan carries its unpaid pairs
forward; later expenses add direct debts. Pending records affect balances only when completed and are
checked against current recommendations when stale. A zero net balance can still have direct payments
to complete, so the group is settled only when no transfers remain. Members and whole families must
clear those transfers before removal or departure.

### 7.2 Settle Up screen
The reviewed financial workflow is implemented in source and awaits rollout and deliberate group
activation. Enabled protected groups use the shared reviewed journey in **Settle Up** and expense
sheets (see §5.4); **Financial review** remains available for corrections and retained credit.
The rest of this subsection
describes the existing workflow for groups that have not been upgraded. Net balances and suggestions
alone do not establish which individual expense shares have been paid.

Open via the group's **Settle Up** button. It shows the current backend-authoritative *Pays → Receives*
recommendations. Every supported currency uses whole major units, such as **LKR 1,250**, never
LKR 1,249.67. The group is reconciled together, so total paid always equals total received.
The screen shows **Simplified debts** when simplification is on and **Direct repayment plan** when it
is off. The app, XLSX, and PDF use the same transfers. Reports label optimized simplified routes
**Minimum payment plan** or **Simplified payment plan**, depending on the optimizer used.

**Recording a payment**
- Tap **Record payment** on a pair to open the amount box. It's **pre-filled with the full amount owed**
  and shows a **Max** hint. You can record the full amount or a positive partial amount up to that
  maximum (**no overpayment**). New and amount-edited payments must be whole major-currency units for
  every supported currency. Tap **Continue**, then confirm
  on the *"Confirm _X_ paid _amount_ to _Y_?"* guard.
- Only the **receiver** (the person getting the money) or a **group admin/owner** can record a payment —
  the payer can't mark their own debt paid. If a family wallet is receiving, any account linked to a
  person in that family can confirm it. Everyone else can still see the recommendations and history.
- On confirm, every balance is recomputed from the ledger. The remaining amount may shrink, disappear,
  or be routed to a different receiver; a recorded payment itself never changes or disappears.
- Android activity notifications identify the payer, receiver, group-currency amount, and whether
  this payment only **partly paid** the current payer → receiver payable or **settled** it. That
  classification uses the payable immediately before this payment; unrelated group debts do not
  change the wording.

**Paying through an external UPI app**
- The account linked to the suggested payer can tap **Pay via UPI**. Choose a linked recipient who
  has saved a UPI ID, enter a full or partial group-currency amount, and review the server's INR
  conversion. Approving this screen does not move money or change the group balance.
  If the receiver hasn't shared a UPI ID, the sheet shows a short message such as
  “Priya hasn't shared a UPI ID.” Use the close icon in the header to dismiss it.
- Before copying anything or opening an app, Splitora saves a payment attempt with the reviewed
  recipient, UPI ID revision, original group amount, exact INR amount, quote, and handoff method. If
  that save fails, the UPI ID is not copied and no payment app opens. Only one unresolved attempt can
  exist for the same payer → receiver direction, including when several accounts belong to a payer
  family. Only the exact account that started it can resume it; another payer-family account receives
  a generic pending message and is not shown the attempt snapshot or payer-entered reference.
- In the external payment app, complete all four steps yourself: **paste the copied UPI ID**, **verify
  the recipient shown by the app**, **enter the displayed INR amount**, and **review and authorize the
  payment inside that app**. Splitora does not submit a payment, receive an intent result, or ask
  for your UPI PIN.
- After a copy-only handoff, **I've paid** and **Not paid** appear immediately. After Splitora
  opens a supported UPI app, those choices appear when you return to Splitora. A failed copy or
  launch falls back to copy-only and remains saved so the initiating payer can resume or cancel it
  from **UPI payment activity**. If an app launch reports success but never leaves Splitora, tap
  **App didn't open / continue manually** to reach the same paid/not-paid decision without getting
  stuck.
- Choose **I've paid** to report a transfer. The optional transaction reference is a note for
  the people involved and does not verify the transfer with the bank. Unreported starts expire
  after 24 hours.
- In **Settle Up**, the receiver or a group admin selects **Approve** once. An approval needs
  no reference, explanation, or ledger selection. When a new ledger entry loads under **Payments**,
  it shows **Paid**. Reports linked to an existing entry can still show **Already recorded**.
- When the balance is zero or the original obligation cannot be safely identified, approval
  resolves the report and leaves the balance unchanged. Use **Financial review** for ledger
  corrections. Older guarded-group reports appear in **UPI payment activity**. Intent-linked
  reports appear under **Existing payments and approvals**, where receipt approval and expense
  allocation are tracked separately.
- Only the selected UPI owner is notified when confirmation is requested; only the initiating payer
  is notified of confirmation, non-receipt, or review closure. A successful confirmation uses the
  same payer, receiver, group-currency amount, and **partly paid**/**settled** wording as a manual
  payment when a ledger entry is posted. Confirmation without posting, non-receipt, and closure use generic
  workflow wording. Tapping a confirmation notification highlights the recorded payment when it is
  available in **Payments**. Requests and review notifications highlight the matching activity.
  Other authorized recipient-family accounts and group reviewers can use the persisted in-app list.
  Administrators may inspect a recipient's current UPI details for an active recommendation, but only
  a linked payer account can start the handoff.

**Payment history**
- **View payment proof** appears on a recorded payment or a submitted payment report when you can
  access its attached image. If you recorded or reported the payment and can upload a proof image,
  use **Attach proof** to add one JPEG, PNG, or WebP image up to 5 MB. The receiver confirms receipt
  through the payment review flow.
- Payment history is chronological and separate from the live route, so recomputation never makes an
  old payment look as though it belonged to a new pair. Each entry shows payer, receiver, amount,
  date/time (in **IST**, UTC+05:30), optional remark, and a **Paid** badge. A confirmed UPI transfer
  appears once under **Payments** when its linked entry loads.
- The receiver or an admin can **edit** (pencil) or **delete** (trash) a payment. Deleting re-opens its
  ledger effect. A note-only edit preserves any legacy decimal amount exactly; changing the amount
  normalizes it to the current whole-unit policy and records an audit entry. Editing a
  recipient-confirmed row opens a remark-only editor: its confirmed ledger amount, UPI amount, quote,
  reference, and confirmation audit are immutable. Deleting that row atomically removes the ledger
  payment and marks the audit **Payment removed** instead of deleting it.
- After all suggested payments are recorded, no whole unit remains to transfer and the group is settled.

Payments are durable: adding new expenses later never voids them — a recorded payment keeps offsetting
the recomputed balance (and can even flip who owes whom if someone has now overpaid). Settlement never
fetches a new exchange rate; it uses the canonical group-currency amount locked onto each expense.

### 7.3 Financial review in upgraded groups

Open **Financial review** from Settle Up or member management. Financial actions require a live
connection. Existing offline payment/expense drafts are preserved and need explicit online review;
they are not automatically submitted after an upgrade. Older clients show an upgrade or correction
message before changing a protected group's finances.

- **Review payment** selects an expense share and actual paying/receiving people. Group payments
  preview the cash and all dependent expenses. A report records a claim; the receiver or authorized
  reviewer confirms the exact received money separately. Confirmed money may remain credit while
  allocation is stale or waits for other approvals. Receipt confirmation never shrinks reported money.
- **Review financial change** shows before/after balances, reopened shares, affected bundles and
  retained credit. The creator or admin can apply an uncovered expense correction. Once there is
  approved external coverage or payment work, a current admin must approve. Amount, payer, people,
  split, refund sign and conversion edits create a new revision. Older revisions and FX evidence remain.
- **Reverse coverage** reopens the whole affected bundle and releases its source claims. Confirmed
  money remains recorded once as credit. **Correct payment record** changes the recorded assertion
  with a reason and preserves the original receipt. It does not mean money was physically returned;
  actual returned money needs a separately reported and confirmed transfer.
- **Preview zero-money offset** changes no coverage. Applying it needs every affected person's
  approval or a reasoned current-admin override. Receiving-family receipt authority does not approve
  another person's shares. Reversal restores all obligations and posts no cash.
- **Correction history** shows attributed actions and effects. Expired or changed reviews need a
  renewed preview. A compensating reversal is a newly reviewed correction; it never erases history.
- **Retained received money** can be explicitly mapped to current shares or a conserving group plan
  by an admin. Reviewing a recommendation never applies it. Unknown history stays visible for review.

Description, category, time, payment-note and receipt updates remain available under existing
permissions. Receipt replacement/removal changes the visible attachment and retains earlier evidence.
Financial edits cancel entirely unreported starts; reported, disputed and confirmed work stays in
review against its original amount, parties and recipient. Late evidence can be recorded without
restoring obsolete sending instructions.

Family edits and reassignment preserve historical wallets and person allocations by default.
Retroactive reallocation needs a separate correction. Removing people or leaving checks gross
obligations, credit, reports, reservations and review cases even when the net balance is zero.
Owners must transfer ownership before leaving. Leave each protected group through reviewed departure
before deleting an account. A group deletion archives its financial history after blockers clear.
A later reversal can reopen a historical wallet without restoring the former member's access.

Historical reconciliation reports are read-only. Migration and activation are separate operator
actions. Exports use the same effective amounts and explain financial corrections and retained credit.

---

## 8. Group chat

Open any group and swipe the group tabs to **Chat**. Chat is shared by the signed-in app users who are
linked to people on that group; a roster-only placeholder cannot chat until that person joins or
claims the profile.

- New messages appear live. If the connection drops, the **Live** label changes to
  **Reconnecting** and missed MongoDB-backed messages are recovered automatically.
- Every message shows the sender's **group member name**. A linked family member appears as, for
  example, **Priya · Sharma Family**, so their identity is clear outside the nested Members list.
  That sent-time label stays on old messages even if the roster is renamed later.
- The Chat tab shows the exact unread count, capped visually at **99+**. Read position is saved to
  the account, so it follows you between phone and web. Messages you send do not count as unread.
- Messages are plain text and can contain up to **2,000 characters**. A message appears immediately
  while it is being saved; if the network request fails, tap **Retry** on that message.
- On Android and iOS, the message box and **Send** or **Save** sit above the keyboard. If you're at
  the bottom, the newest messages stay in view as you type. You can scroll through earlier messages
  while composing or editing a draft with the keyboard open.
- Tap one of **your own** saved messages to **Edit message** or **Delete message**. You can do this at
  any time while you still belong to the group. An edit is marked *edited*. Deletion permanently
  removes the original text and leaves a **Message deleted** placeholder for conversation order.
- The group owner can open **Chat options → Clear chat history**. After confirmation, this
  permanently removes all existing messages and deletion placeholders for every member. Admins do
  not receive this owner-only power.
- Removing a linked person from the group immediately removes their chat access. Their historical
  sender label remains understandable to the people who still have access.
- Tap another person's message to **Report message** or **Report person**. Group members with
  chat access can see each other's messages. Previously filtered messages can appear when you reopen
  Chat after blocking is retired.
- The receipt viewer also offers **Report receipt**. Splitora can remove message
  text, hide the reported receipt revision or suspend posting after review. Replaced receipts are
  identified separately so a new image is not mistaken for the reported one.

On Android, a new message can also produce a push notification for other signed-in group members.
The notification identifies the sender and group but never includes the message text; tapping it
opens the matching group's Chat tab. Chat v1 does not include images, reactions, typing/online
presence, or per-message seen receipts.

Android may show activity notifications on the lock screen. Depending on the activity, this can
expose the group name, chat sender, expense creator and description/category, or payment parties and
amount. Payment notes, UPI references/IDs, chat text, emails, receipts, credentials, and tokens are
never included in notification copy. Use Android's lock-screen notification-privacy setting if you
do not want these activity details visible while the phone is locked.

---

## 9. Reports & Export (XLSX / PDF)

The bottom-tab **Reports** lists your groups. Tap **XLSX** for Excel or **PDF** for a printable report.
The existing browser download and sharing flow is unchanged.

Each download includes the group's complete transaction history. Trip dates, included expense dates,
and included settlement dates are shown separately. Re-export from the app when financial results change.
The summary omits member counts, share codes, the separate currency field, and export time.
All money is in the group's official currency, rounded using the app's existing whole-unit policy.
Values use Indian digit grouping and a currency symbol, such as **₹2,72,628**.

The workbook contains four standard tabs:

1. **Summary** shows gross spending, money back, net spending, and the amount still to settle
   as a vertical Measure/Amount table. The person-by-category pivot follows immediately.
   One funding table separates each account's gross funding, money back, and net funding.
   A native Excel PivotTable groups **family/account → person** by category and sums **Expense share**.
   Expand or collapse families, filter categories/accounts/people, or use the date and entry-type
   filters. Saved results are available before refreshing. In desktop Excel, select the pivot to open
   its field list; double-click a value to inspect its contributing allocation rows.
   There are no charts. **Pivot filters change only the pivot**; headline figures continue to show the
   whole trip. The Total column, account subtotals and grand totals are bold.
2. **Members & Families** separates **Expense share**, **Net funded**, **Before settlements**,
   **Settlements paid**, **Settlements received**, **Balance now**, and **Action**.
   Family totals are bold and their member rows are indented and expandable. Members show their own
   expense shares and existing positions within the family. Funding and payments stay on the family
   account. Child rows are included in the family total and excluded from account grand totals and
   settlement instructions.
3. **Transactions** is a filterable Excel Table with one row per participating person, including
   genuine zero allocations. Every row repeats the expense metadata so filtering preserves context.
   Sum **Expense share** for cost analysis. **Expense total** is repeated context and must not be summed
   across participants. Account ID and Person ID columns are omitted. The grouped detail columns contain the expense ID, original currency/amount,
   stored exchange rate, effective/requested rate dates, provider, mode, and original Exact allocations.
4. **Payments** starts with the outstanding suggested transfers and their total. The eligible settlement
   history follows, including both legacy settlements and recorded payments, with separate source totals.
   Suggestions are labelled **Suggested** and never count as recorded payments. **Recipient confirmed**
   appears only when supported by the recorded payment source. Dates and timestamps display in **IST**
   and remain sortable. UPI IDs, mobile numbers, private payment attempts, and transaction references
   are omitted.

All tabs are unfrozen and use compact rows and columns. The exports omit adjustment columns,
payment notes and reconciliation or review commentary. There is no separate Adjustments tab.
Supporting migration, verified historical rounding and correction evidence remain in the app's ledger
and internal reporting model. Final balances and expense shares are unchanged.
A report that cannot explain its source ledger returns a reconciliation error instead of a download.
Historical people/accounts retain their stable IDs; missing names or person attribution are labelled.

For every settlement account:

**Balance now = Net funded − Expense share + Settlements paid − Settlements received + Adjustments**

Green receiving balances say **Receive**, red paying balances say **Pay**, and grey zero balances say
**Settled**. Money-back allocations also use green, even though their numeric expense shares are negative.
A positive cost share is a cost allocation, not an instruction to pay somebody.

**Still to settle** is the sum of the selected outstanding payment plan. A direct repayment plan can
require more gross transfers than the sum of positive net balances. Both exports use the app's same
selected direct or simplified plan.

The **PDF** contains the same figures in A4 landscape with an embedded Noto Sans font supporting ₹,
readable body text, repeated table headers, and page numbers. Wide category matrices continue in labelled
column bands with participant identifiers repeated. Transaction sections group each expense with its
participating people beneath it, with structured source metadata and no report notes or charts.

The standard exports no longer contain **Split Math** or a second person-total table. Allocation details
remain available in Transactions and the pivot. Opening, filtering, refreshing, or drilling into the
workbook affects the local file only and never writes to the app.

---

## 10. Practical Workflow Example

> "We're going to Goa, 4 of us. I'm splitting with Riddhi (individual) and the Sharma family (3 people)."

1. **You** create the group *Goa Group* → code is `GOA526`.
2. Share the code with Riddhi. She registers and joins → she shows up as an individual member.
3. You add **Sharma family** (3 people) as a Member.
4. You pay for dinner ₹2,000 → category *Food*, paid-by *You*, split among all → you'll get ₹1,600 back (you owe ₹400 of the ₹2,000), Riddhi owes ₹400, Sharma family owes ₹1,200 (or ₹400 per Sharma).
5. Someone wants only 2 Sharmas to share the cab ride → on the cab expense, under the Sharma family's *"Who took part?"* row uncheck the 1 Sharma who skipped it. In **Per Person** mode the family is now counted as 2 people for that expense only: the cab is divided by the total involved people, those 2 Sharmas each owe the per-person amount, and the third owes 0.
6. At the end of the group, hit **Settle Up**. As money changes hands, the **receiver** (or an admin)
   taps **Settle up** on each current recommendation and confirms the amount — all at once or in
   allowed partial increments. Each payment is logged permanently, and the backend recalculates the
   remaining route; once no payment remains it shows **All square!** or **Settled within rounding**.
7. Bottom-tab **Reports → XLSX or PDF** to keep a permanent record.

---

## 11. Tips & Troubleshooting

- **Icons missing or "font is empty"?** Close Expo Go fully and reopen → re-scan the QR. Asset caches can corrupt; this re-downloads them.
- **Reset emails unavailable?** Delivery depends on the connected service's email setting and provider availability. The owner authorized interim production EmailJS delivery on 4 November; its email flag was enabled at the 20 November observation. Check spam and request a fresh link if needed; links expire after 15 minutes and require explicit confirmation or password submission. Recovery links are never printed in logs. Operators retain the unresolved provider limitation and delivery history in [the email handoff](docs/EMAIL_SETUP.md).
- **Forgot password?** Sign-in screen → *Forgot password?* → email link → choose a new password. If the link is hidden, use Google sign-in or contact Splitora Support.
- **Want to edit a past family split?** Edit the family → choose **Re-split with new members** when prompted. To preserve the old splits, choose **Keep original**.
- **Currency conversion unavailable?** The backend rollout flag may still be off, the historical rate
  may be unavailable, or the provider may be temporarily unreachable. Retry, use an already cached
  result when offered, or enter a manually confirmed bank/card conversion; the app never switches
  providers silently and never saves an unconverted foreign amount. Manual conversion still needs an
  online backend connection so the approved quote can be validated and locked.
- **Precision:** canonical expense conversions are locked at write time and are never re-fetched during
  settlement. Exchange-rate ratios retain decimal precision; active monetary values are rounded
  half-up to whole major-currency units. Automatic splits distribute remainder units payer-first and
  then in visible roster order, so app previews, saved allocations, balances, and reports reconcile.
- **Rollout note for operators:** `MULTI_CURRENCY_EXPENSES_ENABLED` is deliberately **off by default**.
  Before turning it on, run the read-only whole-unit audit and resolve every unsupported group
  currency or invalid stored amount it reports. Enable the flag only after the compatible backend and
  Android client are live. Whole-unit money is application policy rather than a rollout flag. From the
  backend directory, run `python -m scripts.audit_currency_precision --dry-run` for a read-only audit,
  then use `python -m scripts.migrate_whole_unit_money --dry-run` before any separately authorized
  apply or revert operation.
- **Receipts** are stored in MongoDB GridFS and load on demand; legacy inline receipts remain readable.

---

Happy group-splitting! ✈️
