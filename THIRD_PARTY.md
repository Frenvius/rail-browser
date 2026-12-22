# Third-party software redistributed by Rail

Rail links Rust crates into the browser for its built-in content blocker. They
are the only third-party software it ships that is not part of the Chromium
source tree. This file records them, their licenses, and what each Rail release
has to carry to stay compliant.

Releases up to 0.4.1 also bundled uBlock Origin, under the GPLv3. Those releases
keep its source archive as an asset for as long as their installers are offered;
do not delete one without the other.

## Content blocker crates

`src/third_party/rust/rail/vendor/` holds the crates.io sources, unmodified,
that `//third_party/rust/rail` compiles into `chrome.dll`:

| Crate | Version | License |
|---|---|---|
| adblock | 0.13.11 | MPL-2.0 |
| arrayvec | 0.7.9 | MIT OR Apache-2.0 |
| flatbuffers | 25.12.19 | Apache-2.0 |
| idna | 1.1.0 | MIT OR Apache-2.0 |
| idna_adapter | 1.2.2 | Apache-2.0 OR MIT |
| percent-encoding | 2.3.2 | MIT OR Apache-2.0 |
| rustc-hash | 2.1.5 | Apache-2.0 OR MIT |
| seahash | 4.1.0 | MIT |

The seahash package publishes no license file; its `Cargo.toml` carries the
license and the authors. Every other crate keeps its license text beside its
source.

MPL-2.0 is per file. It asks that recipients of the binary can get the source of
the covered files and are told how, which the About section of Rail's settings
does. A change to a file under `vendor/adblock` has to be published under the
same license, so keep Rail's logic outside that directory.

The filter lists are not shipped. The browser downloads them from easylist.to,
easylist-downloads.adblockplus.org, filters.adtidy.org and AdGuard's
FiltersRegistry on GitHub. AdGuard's filters are GPLv3, and the other regional
lists carry the terms of their own authors.
EasyList and EasyPrivacy are licensed GPLv3 or CC BY-SA 3.0 at the user's choice.
Bundling a copy in the installer would bring those terms to the release.
