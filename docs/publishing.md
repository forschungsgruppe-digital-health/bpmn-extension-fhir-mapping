# Publishing

For maintainers: where a release goes, and the setup that npmjs.com and GitHub
Packages need, once per repository. How to make a release is under
[Releasing](releasing.md).

Two repository variables (*Settings → Secrets and variables → Actions →
Variables*) decide where a release goes:

| Variable | Value | A release |
|----------|-------|-----------|
| `NPM_PUBLISH` | `true` | goes to npmjs.com |
| | `stage` | waits on npmjs.com until a person approves it with 2FA |
| `GH_PACKAGES_PUBLISH` | `true` | goes to GitHub Packages |

Unset or `false` means off; any other value fails the checks, and with both off
a release exists on GitHub only. The second name starts with `GH_`, because
GitHub refuses a variable or secret whose name starts with `GITHUB_`.

This repository is meant to use `stage` and `true`: a person looks at each
version before it is public on npmjs.com, because a published version can never
be replaced. Every release goes to both registries, a candidate and a stable
version alike.

## 1. Choose the names

The package is `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`.
The name is final once the first release is staged on npmjs.com (step 3 of
[Set up npmjs.com](#3-set-up-npmjscom)): for npm, a renamed package is a new
package. GitHub Packages accepts only a name in the scope of the owner of the
repository, in lowercase, and npmjs.com needs the npm organization of that name.

The lint plugin `bpmnlint-plugin-fhir-mapping` is private and is not published.

## 2. Run the publish check

```bash
npm run publish:check -- --npm stage --github-packages true --repository forschungsgruppe-digital-health/bpmn-extension-fhir-mapping --private false
```

It fails on everything in the repository that would stop a release, and says how
to fix it. Once a variable is set, CI runs it on every pull request and before
each tag. It cannot see the accounts and settings on the registries.

## 3. Set up npmjs.com

The repository must be public, and your npm account needs 2FA and the right to
publish in the organization `forschungsgruppe-digital-health`.

1. **Create the environment `npm`** (*Settings → Environments*) and allow only
   the branch `main` to deploy. Do not skip this: GitHub would create the
   environment by itself, without that limit. With *Required reviewers*, a person
   must also approve each run.
2. **Add a token for the first publish.** A trusted publisher can only be added
   to a package that exists, so the first version needs a token. On npmjs.com,
   create a granular access token for *All Packages* (the package does not
   exist yet) with *Read and write (publish and stage)* and an expiry of a few
   days. Leave *Bypass two-factor authentication* off. Save
   it as the secret `NPM_TOKEN` **of the environment `npm`**, never of the
   repository, where a workflow on any branch could read it.
3. **Set `NPM_PUBLISH` to `stage`,** merge the release pull request and
   [approve](#approve-a-staged-version) the version. npm publishes an empty
   version `0.0.0-stage` at once, before any approval: from then on the name is
   taken and everybody can see it. Until the first stable version is approved, a
   plain `npm install` gets that empty version, and a release candidate needs
   `@rc`.
4. **Delete the secret `NPM_TOKEN` and revoke the token,** right after the
   approval. If the secret stayed, npm would use it without a word whenever the
   trusted publisher does not work. Under *Publishing access* of the package,
   choose *Require two-factor authentication and disallow tokens*.
5. **Right before the next release, add the trusted publisher.** On npmjs.com,
   open the settings of the package:

   | Field | Value |
   |-------|-------|
   | Publisher | GitHub Actions |
   | Organization or user | `forschungsgruppe-digital-health` |
   | Repository | `bpmn-extension-fhir-mapping` |
   | Workflow | `release-please.yml` |
   | Environment | `npm` |
   | Allowed action | only `npm stage publish` |

   Upper and lower case matter, and npm does not check what you type. A new
   trusted publisher expires if no publish succeeds with it within 2 days.
6. **Merge the release pull request.** If `publish-npm` fails, delete the trusted
   publisher and add it again, because npm cannot edit one. Approve what was
   staged. Then [re-run the failed job](releasing.md#when-a-release-run-fails).

Repeat steps 5 and 6 if you rename `release-please.yml`.

### Approve a staged version

The summary of the job `publish-npm` lists what waits. A published version is
final, so check first:

- The version is the one of the release pull request, and the tag is `latest`
  (for a candidate, `rc`).
- The `shasum` is the one in `publish-plan.json`, in the artifact `packages` of
  the run. `npm stage download <stage-id>` gets the package itself, to try it.

Then approve it on npmjs.com, under *Staged Packages* in the menu of your avatar,
or here. This needs npm 11.15 or later; with an older one, write
`npx npm@11 stage …`:

```bash
npm login --registry https://registry.npmjs.org
npm stage list @forschungsgruppe-digital-health/bpmn-extension-fhir-mapping --registry https://registry.npmjs.org
npm stage view <stage-id> --registry https://registry.npmjs.org
npm stage approve <stage-id> --registry https://registry.npmjs.org
```

`npm stage reject <stage-id>` rejects it. Release the fix as the next version,
because the tag and the release on GitHub exist already.

## 4. Set up GitHub Packages

1. Check under *Settings → Packages* of the organization that members may
   create packages.
2. Create the environment `github-packages`, for the branch `main` only and
   without a secret. Add *Required reviewers*: this job does not wait for the
   approval on npmjs.com, so without a reviewer the version is on GitHub Packages
   before anybody has looked at it.
3. Set `GH_PACKAGES_PUBLISH` to `true` and merge the next release pull
   request.
4. Open the new package on GitHub, then its *Package settings*:
   - It must be linked to this repository. If it is not, add the repository under
     *Manage Actions access* with the role *Write*.
   - It may be private. You can change that under *Danger Zone*, but a public
     package can never become private again.

To install from there, a user needs a line in `.npmrc`,
`@forschungsgruppe-digital-health:registry=https://npm.pkg.github.com`, and a
token, also for a public package. From npmjs.com neither is needed.

## Good to know

- **To stop publishing,** delete the variable.
- **Never publish by hand,** not even to fix a mistake: release the next version.
- **While a release run waits for a reviewer,** merge nothing into `main`, as
  for any run that is [not finished](releasing.md#the-release-pull-request).
- **To see what is set:** `npm run template:status -- --settings` reads the two
  variables and both environments, and lists what is left to do. It changes
  nothing.
- **Candidates** get a tag of their own: `0.1.0-rc.1` is installed with
  `npm install <package>@rc`, never by a plain `npm install`. How to release
  one is under [Release candidates](releasing.md#release-candidates).
- **To check where a package comes from:**
  `gh attestation verify <file>.tgz --repo forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`.
