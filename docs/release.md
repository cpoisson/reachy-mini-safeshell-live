# Releasing

One Space holds the page and the robot app. This repository's `main` goes to a private staging Space; its latest release
tag goes to the public one. It is the flow of reachy-mini-santa-factory.

| Space | Visibility | Takes |
|---|---|---|
| `cpoisson/reachy-mini-safeshell-live-staging` (created by the first staging deployment) | private | `main`, or a branch |
| [cpoisson/reachy-mini-safeshell-live](https://huggingface.co/spaces/cpoisson/reachy-mini-safeshell-live) | public | the latest tag `v<version>` |

`tools/deploy.sh` takes one commit from GitHub, puts the Space together in a temporary folder (`tools/build_space.sh`) and
uploads it. Your checkout is not used and does not change. Run it with `hf auth login` done.

1. **Staging**: `tools/deploy.sh staging`, or `tools/deploy.sh staging origin/<branch>` before a merge. Open the Space and
   try **Compare moves** on the robot. Then install the app from the staging Space and drive the head. It has the same
   package name as the public app: it replaces it on that robot.
2. **Tag** the commit of `main` that passed: `git tag v0.1.0 <commit>`, then `git push origin v0.1.0`. The tag's version
   becomes the app's version.
3. **Prod**: `tools/deploy.sh prod` deploys the highest `v*` tag.

To roll back, delete the faulty tag on GitHub and deploy prod again. This works back to the first tag. To go back to the
page without the app, revert the Space to its commit on Hugging Face.
