# Manual shop image release · ADR-055

`shop-release.yml.example` is **inactive**. Nothing in this directory publishes, provisions infrastructure, changes runtime settings or opens sales. The static website and store releases are separate. Do not install or release without owner approval.

## Prerequisites for the operator

- Use an **existing** Azure Container App with one container, `Single` revision mode, min/max replicas both 1, external HTTPS ingress to port 8080, a working readiness probe and its direct Azure public FQDN reachable from the runner. The last approved shop image must already be running, healthy and pullable as `ghcr.io/<lowercase-owner>/<lowercase-repository>-shop@sha256:<64 hex digits>`. Keep that digest and its tag. No bootstrap or tag-only fallback.
- Confirm the existing package is linked to this repository, grants its Actions token write access and has the intended visibility. Provide the app with independent **read-only** pull access. Never put credentials, paid files or customer data in the repo, image, artifacts or logs; treat all as public. Review the Dockerfile and `.dockerignore` together.
- Verify the [runtime configuration and launch blockers](README.md#runtime-only-after-approval) separately. Keep `SHOP_LIVE_CHECKOUT` **absent**. If already selling, pause new offers with approval, remove only this switch and wait for the resulting revision to be healthy **before** releasing. Keep web fulfilment in `live` mode for existing buyers and retain all enabled store verifiers. Never switch to `off` or loopback `sandbox` to pause purchases. Keep keys, private objects and verified access intact. Review outstanding hosted sessions separately.

## Install once, by owner-reviewed PR

1. In GitHub **Settings → Environments**, configure `shop-release` **before** installing. Require owner review, prevent self-approval and bypass, and allow deployments only from the protected **branch** `main`, not tags. Use a separate authorized operator to dispatch. If these protections cannot be enforced, stop.
2. Use an existing Azure identity with GitHub OIDC trust limited to issuer `https://token.actions.githubusercontent.com`, audience `api://AzureADTokenExchange`, subject `repo:<owner>/<repository>:environment:shop-release`. Scope its Azure rights to reading/updating this app and reading its revisions. No subscription-wide admin rights, runtime secrets, storage access or long-lived login key. Configure **environment secrets** `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `SHOP_RESOURCE_GROUP`, `SHOP_CONTAINER_APP`. GHCR uses only the job's `GITHUB_TOKEN`.
3. Hive landing excludes `.github/workflows/`. In a separate owner-managed branch from current `main`, after this template has landed, run from the repository root:

   ```sh
   test ! -e .github/workflows/shop-release.yml &&
     cp src/shop/shop-release.yml.example .github/workflows/shop-release.yml
   cmp src/shop/shop-release.yml.example .github/workflows/shop-release.yml
   actionlint .github/workflows/shop-release.yml
   ```

   Review the pinned actions, build context, environment rules and diff. Submit **only** `.github/workflows/shop-release.yml` for normal review and owner merge to `main`. Do not add any push, tag, scheduled or automatic deployment trigger. Later template edits do not update the installed copy; repeat review for any change.

## Rehearse and release

1. GitHub **Actions → Shop release → Run workflow → main**. Leave `release` unchecked. Verify Node 22 tests, one Linux/amd64 build and a fresh network-isolated, read-only startup with successful `/health` and blocked checkout. No GHCR or Azure job runs. Before production use, rehearse release and failed-health rollback on an approved, already provisioned non-production target with isolated credentials and no live sales.
2. For an approved replacement, privately record the current revision and digest, verify recovery and store restores, and freeze concurrent changes. Dispatch again on `main`, this time checking `release`. The reviewer must confirm the exact commit, successful tests, budget, rollback target and [launch checks](README.md#runtime-only-after-approval) before approving `shop-release`. If approval or the one-day image artifact expires, dispatch a fresh run; do not rerun only the release job.
3. The release job verifies the saved image checksum and the existing healthy revision, pushes that same image under a unique commit/run tag, and deploys the registry's **digest**. It requires the exact new revision, matching image, Azure health and an uncached HTTP 200 with `{"ok":true}` at the app's own HTTPS `/health`. This is a startup check, **not** proof of entitlement or a reason to enable payments.
4. Confirm disabled new checkout, verified web delivery and fresh-browser recovery, iOS/Android purchase restoration and offline access, refund rejection, free practice and existing tips. Keep new sales paused until a separate owner decision. Do not collect order IDs, proofs, addresses or signed links in logs.

## Recovery

If update or health fails, the job checks the previous revision or redeploys its recorded digest with a fresh suffix when the candidate is still ours. It repeats the revision and HTTPS checks and **fails the run even after successful rollback**. Never cancel during rollout. Cancellation, timeouts, concurrent changes, failed Azure reads or later functional regressions require manual inspection. A published tag may remain; do not delete the prior image.

For a failed or uncertain release, keep sales paused. In a private operator session, confirm the target and current app state, then restore the last verified digest using the **current** runtime settings, not a historical revision that could reopen checkout. Supply the reviewed non-secret target values locally; never paste them in a public log:

```sh
az containerapp update --resource-group "$GROUP" --name "$APP" \
  --image "$PREVIOUS_IMAGE_BY_DIGEST" --revision-suffix "restore-$(date +%s)" --output none
```

Verify the exact latest and ready revision, its image and `Healthy` state in Azure; check direct `/health` again and repeat step 4. Escalate if any check fails. Do not delete buyer records, private assets, credentials or device progress. To retire the workflow, disable it in Actions and remove only the installed file by owner-reviewed PR; this does not revert an app release.
