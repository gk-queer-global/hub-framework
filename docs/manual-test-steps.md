# Manual test steps: Resource directory (Go hub + qg-frontend-v2)

Checks every screen and the admin flow by hand. Automated layers (unit, integration, end-to-end conformance, frontend Jest + axe) are listed in [`apps/queerglobal/README.md`](../apps/queerglobal/README.md) and the qg-frontend-v2 README.

## Setup

1. In a terminal at the hub-framework root, start the hub with a fresh database:
   ```sh
   ADMIN_TOKEN=manual-test-token DB_PATH=/tmp/qg-manual.db CORS_ALLOWED_ORIGINS=http://localhost:3000 go run ./apps/queerglobal
   ```
   Expected: the log line `queerglobal listening on :8080 (db /tmp/qg-manual.db)`.
2. In a second terminal: `curl -i http://localhost:8080/health`.
   Expected: `200` with `{"status":"ok"}`.
3. In a third terminal at the qg-frontend-v2 root (branch `claude/project-thread-varrr5`):
   ```sh
   npm install
   REACT_APP_HUB_URL=http://localhost:8080 npm start
   ```
   Expected: the browser opens http://localhost:3000 and the home page renders as before.

## Public list (empty)

4. Open http://localhost:3000/resources.
   Expected: heading "Community resources", a Search box, a Kind dropdown ("All kinds" plus 7 kinds), a Search button, "0 resources found" and "No resources match. Try fewer words or another kind."

## Submit form

5. Click "Submit a resource" (goes to `/resources/new`). Click "Submit resource" with every field empty.
   Expected: a red box "There is a problem with your submission" takes focus and lists "Title is required." and "Kind is required." as links; the Title and Kind fields show the same messages. No request appears in the hub log or the browser Network tab.
6. Click the "Title is required." link.
   Expected: focus moves to the Title field.
7. Type `ab` in Title and press Tab.
   Expected: "Title must be at least 3 characters." appears under Title (no summary box change until you submit again).
8. Type `http://insecure.example` in Website link and press Tab.
   Expected: "Link must start with https://."
9. Fill in: Title `Trans Health Clinic`, Kind `Medical`, Location `Albany, NY`, Website link `https://clinic.example`, Description `Free walk-in care on Tuesdays`. Click "Submit resource".
   Expected: "Thank you for your submission" and "“Trans Health Clinic” was received and is waiting for a moderator to review it."
10. Click "Submit another resource" and submit a second one: Title `Queer Housing Co-op`, Kind `Housing`, Description `Shared rooms for LGBTQ+ youth`.
    Expected: the same confirmation for "Queer Housing Co-op".
11. Submit a third: Title `Spam listing`, Kind `Business`.
    Expected: the same confirmation.
12. Open http://localhost:3000/resources.
    Expected: still "0 resources found" (pending submissions are hidden).

## Admin queue

13. Open http://localhost:3000/admin/resources.
    Expected: heading "Moderation queue" and an "Admin token" password field.
14. Click "Sign in" with the field empty.
    Expected: "Enter the admin token."
15. Type `wrong-token` and click "Sign in".
    Expected: the sign-in form comes back with "That admin token was not accepted."
16. Type `manual-test-token` and click "Sign in".
    Expected: the "Show" dropdown set to "Pending review", a "Sign out" button, and the three submissions newest first (Spam listing, Queer Housing Co-op, Trans Health Clinic), each with "Status: pending" and Approve / Reject buttons.
17. Open the browser dev tools: Application, then Session Storage for http://localhost:3000.
    Expected: key `qg.adminToken` holds the token. Local Storage has no such key.
18. Click "Approve" on Trans Health Clinic, then on Queer Housing Co-op.
    Expected: each disappears from the queue and "Approved “…”." is announced above the list.
19. Click "Reject" on Spam listing.
    Expected: it disappears; "Nothing is waiting for review." is shown.
20. Change "Show" to "Rejected".
    Expected: Spam listing with "Status: rejected" and no buttons.
21. Click the Spam listing title.
    Expected: its detail page with the notice "This resource is rejected and is not shown to the public."

## Public list, search and filter

22. Open http://localhost:3000/resources.
    Expected: "2 resources found": Queer Housing Co-op first, then Trans Health Clinic (ordered by submission time, newest first).
23. Type `CLINIC tuesdays` in Search and click Search.
    Expected: the URL becomes `/resources?q=CLINIC+tuesdays`; only Trans Health Clinic ("1 resource found"). Case is ignored and every word must match.
24. Clear Search, choose Kind "Housing", click Search.
    Expected: URL `/resources?kind=housing`; only Queer Housing Co-op.
25. Reload the page.
    Expected: the same filter is still applied and shown in the form.

## Detail

26. Click Trans Health Clinic.
    Expected: `/resources/<uuid>` with the title as heading, Kind "Medical", Location "Albany, NY", Website link `https://clinic.example` (opens in a new tab), Listed date, and "About this resource" with the description.
27. Back on the admin page, click "Sign out", then open the Spam listing detail URL from step 21 again.
    Expected: "Resource not found" and "This resource does not exist or has not been approved yet."

## API checks (contract edges)

28. `curl -i -X DELETE http://localhost:8080/api/resource/anything`
    Expected: `405` with an `Allow` header and `{"error":"method_not_allowed"}`.
29. `curl -i -X POST http://localhost:8080/api/resource -H 'Content-Type: application/json' -d '{"title":"Hack","kind":"legal","status":"approved"}'`
    Expected: `400` with `"error":"validation"` and a details entry about `status`.
30. `curl -i 'http://localhost:8080/api/resource?status=pending'`
    Expected: `401` with `{"error":"unauthorized"}`.

## Accessibility spot checks

31. On `/resources/new`, use only the keyboard: Tab through every field and submit.
    Expected: each field has a visible focus outline and a spoken label (check with VoiceOver or NVDA); errors are announced.
32. In the admin queue with a screen reader, move to an Approve button.
    Expected: it is announced as "Approve <title>".

## Cleanup

33. Stop both servers (Ctrl+C) and delete `/tmp/qg-manual.db*`.
