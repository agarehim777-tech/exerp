# Internal message access rollout

Deploy the message scope and participant migrations with the matching client.
Do not treat a successful migration alone as a rollout: older clients cannot
create an internal thread with the verified recipient IDs the database requires.

## Existing history

- Internal threads created before the participant migration remain in
  `message_threads` with an empty roster. Nobody using the authenticated API,
  including tenant administrators, can read those rows.
- Do not assign access by names, client-entered labels, or legacy picker IDs:
  those values do not prove the creator's or recipients' identities.
- Before production, count legacy internal threads per tenant in staging.
  Agree on a recovery process for history that must be made available. It
  requires verified account mappings and a separate reviewed migration.
- Support ticket threads are still governed by the Support permissions.

## Staging checks

1. Create a direct thread and a group with real staging accounts.
2. Open them as an included user. Verify a colleague and a different tenant
   cannot see them, even when they have module permissions.
3. Check that support comments still appear in the matching support task thread,
   and that linking a private thread to a ticket does not copy its messages.
4. Confirm that legacy rows still exist but are not returned to authenticated
   users. Validate the matching client before releasing to production.
