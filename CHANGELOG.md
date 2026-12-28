# Changelog

## [1.3.0](https://github.com/kontourai/forage/compare/v1.2.0...v1.3.0) (2026-12-28)


### Features

* defer single-page reads when robots rules cannot be confirmed ([#116](https://github.com/kontourai/forage/issues/116)) ([70a010a](https://github.com/kontourai/forage/commit/70a010af83f2fe81b2fefe8b110952b1f634b2bb))

## [1.2.0](https://github.com/kontourai/forage/compare/v1.1.0...v1.2.0) (2026-12-23)


### Features

* allow a fetch to be redirected to named hosts ([#113](https://github.com/kontourai/forage/issues/113)) ([4b7d8b9](https://github.com/kontourai/forage/commit/4b7d8b9927a8cbfb69674ca4fe4a2521960de59f))

## [1.1.0](https://github.com/kontourai/forage/compare/v1.0.3...v1.1.0) (2026-12-23)


### Features

* follow robots.txt wildcards and groups, and report why a fetch failed ([#111](https://github.com/kontourai/forage/issues/111)) ([a701b20](https://github.com/kontourai/forage/commit/a701b201c46eda0a74723ac6a27d922c3c9d3570))

## [1.0.3](https://github.com/kontourai/forage/compare/v1.0.2...v1.0.3) (2026-12-16)


### Fixes

* recheck robots after failed or partial lookups ([#109](https://github.com/kontourai/forage/issues/109)) ([c98db08](https://github.com/kontourai/forage/commit/c98db0845c2862bf83352f0b11c4a70959fdb61d))


### Documentation

* map production inputs to canonical freshness reviews ([#93](https://github.com/kontourai/forage/issues/93)) ([5159135](https://github.com/kontourai/forage/commit/51591351e273276b0072268d11cb1af74e31307a))

## [1.0.2](https://github.com/kontourai/forage/compare/v1.0.1...v1.0.2) (2026-10-16)


### Documentation

* adopt docs-kit gate, Pages site, and MCP bundle ([#83](https://github.com/kontourai/forage/issues/83)) ([894788f](https://github.com/kontourai/forage/commit/894788fdd4a5d7d12e81760447064e9f365b52de))
* declare purpose and building blocks in Corpus v2 ([#86](https://github.com/kontourai/forage/issues/86)) ([407d2c2](https://github.com/kontourai/forage/commit/407d2c2094086aa2378973caab2673cd21508642))
* describe acquisition contracts without crawler caricatures ([#89](https://github.com/kontourai/forage/issues/89)) ([9ff620b](https://github.com/kontourai/forage/commit/9ff620ba6145d103a51e6b513a24de0f54592834))
* **readme:** add badges and documentation link to header ([#85](https://github.com/kontourai/forage/issues/85)) ([c702f85](https://github.com/kontourai/forage/commit/c702f85315a35dcea7e38bfa6eb69a56a6742ecb))

## [1.0.1](https://github.com/kontourai/forage/compare/v1.0.0...v1.0.1) (2026-09-28)


### Fixes

* **store:** correct source-lock comments and test the Linux machine identity ([#80](https://github.com/kontourai/forage/issues/80)) ([7cce1be](https://github.com/kontourai/forage/commit/7cce1be76583972d278ec96d9600edd5d26097bb)), closes [#78](https://github.com/kontourai/forage/issues/78)

## [1.0.0](https://github.com/kontourai/forage/compare/v0.7.0...v1.0.0) (2026-09-28)


### ⚠ BREAKING CHANGES

* new text captures have a different snapshotSha256 (and so a different sourceRef) than earlier-format captures of the same response, and a different bodyHash when the bytes are not plain UTF-8 (a non-UTF-8 charset, a byte-order mark, or invalid UTF-8).
* new text captures have a different snapshotSha256 (and so a different sourceRef) than earlier-format captures of the same response, and a different bodyHash when the bytes are not plain UTF-8 (a non-UTF-8 charset, a byte-order mark, or invalid UTF-8).

### Features

* add snapshot pruning and make filesystem latest() read one record ([#76](https://github.com/kontourai/forage/issues/76)) ([6a98cc9](https://github.com/kontourai/forage/commit/6a98cc91ff874812c29a4f48fd847a010bde46e5))
* hash text snapshots by their bytes and keep the declared charset ([#75](https://github.com/kontourai/forage/issues/75)) ([86efb30](https://github.com/kontourai/forage/commit/86efb30ab44d9fcb0457a57af943daf633a6fb6d)), closes [#73](https://github.com/kontourai/forage/issues/73)

## [0.7.0](https://github.com/kontourai/forage/compare/v0.6.1...v0.7.0) (2026-08-26)


### Features

* expose bounded verified source-head witnesses ([#64](https://github.com/kontourai/forage/issues/64)) ([44af4eb](https://github.com/kontourai/forage/commit/44af4ebd422f7a429ee3c196576afd85784f71d8))

## [0.6.1](https://github.com/kontourai/forage/compare/v0.6.0...v0.6.1) (2026-08-26)


### Fixes

* **provenance:** isolate exact lookup reference ([#61](https://github.com/kontourai/forage/issues/61)) ([5f7a762](https://github.com/kontourai/forage/commit/5f7a7625c74af3ffc4d21df6cc549247d375876e))

## [0.6.0](https://github.com/kontourai/forage/compare/v0.5.1...v0.6.0) (2026-08-26)


### Features

* **kit:** declare builder.build workflow routing ([#54](https://github.com/kontourai/forage/issues/54)) ([daae601](https://github.com/kontourai/forage/commit/daae601c58edf307201e3cdcac86c898600f2793))
* **snapshot-store:** expose typed integrity failures without silent fallback ([#59](https://github.com/kontourai/forage/issues/59)) ([2002eed](https://github.com/kontourai/forage/commit/2002eed3c5cc54dfd3ff1f7463fcc88b10b0ea99))

## [0.5.1](https://github.com/kontourai/forage/compare/v0.5.0...v0.5.1) (2026-08-02)


### Fixes

* fail the test suite when zero test files are discovered ([#52](https://github.com/kontourai/forage/issues/52)) ([bfa4513](https://github.com/kontourai/forage/commit/bfa4513e7ae4611e02106dbbfc01d57d75a43c89)), closes [#49](https://github.com/kontourai/forage/issues/49)

## [0.5.0](https://github.com/kontourai/forage/compare/v0.4.1...v0.5.0) (2026-07-27)


### Features

* **fetch:** let a caller withhold HTTP validators ([#34](https://github.com/kontourai/forage/issues/34)) ([e1b97dc](https://github.com/kontourai/forage/commit/e1b97dcea66429db7b90ac51964ef06a3f86afc5))


### Documentation

* content sweep — accuracy and clarity fixes ([#30](https://github.com/kontourai/forage/issues/30)) ([bdd3b83](https://github.com/kontourai/forage/commit/bdd3b83ff975b641fe4aaf289632af3d3e453370))

## [0.4.1](https://github.com/kontourai/forage/compare/v0.4.0...v0.4.1) (2026-07-19)


### Fixes

* bound fetched snapshot bodies ([#22](https://github.com/kontourai/forage/issues/22)) [skip ci] ([13143c8](https://github.com/kontourai/forage/commit/13143c8e486d45847a30665b8588a7608a211678))
* harden filesystem snapshot history [skip ci] ([a92f835](https://github.com/kontourai/forage/commit/a92f83528c560720cd075edcb0e42fd03d7c9147))
* harden release ancestry verification ([#27](https://github.com/kontourai/forage/issues/27)) ([4d12b90](https://github.com/kontourai/forage/commit/4d12b903061e1f520b7c00e372bcaf6a6041a4e1))
* restore released version authority ([#24](https://github.com/kontourai/forage/issues/24)) [skip ci] ([1a4b397](https://github.com/kontourai/forage/commit/1a4b3973ffb18ce7b72dce0ff0e1ab72c277a6ad))

## [0.4.0](https://github.com/kontourai/forage/compare/v0.3.0...v0.4.0) (2026-07-19)


### Features

* resolve exact snapshots from durable references ([#16](https://github.com/kontourai/forage/issues/16)) ([3b9fb3b](https://github.com/kontourai/forage/commit/3b9fb3b26ee3ac7028b2a9a9b9525a73cdeb2823)), closes [#15](https://github.com/kontourai/forage/issues/15)


### Fixes

* make immutable filesystem records crash-atomic, bound and canonicalize history, enforce source isolation, and reserve writes at the configured retention ceiling before the initial 0.4.0 publication

## [0.3.0](https://github.com/kontourai/forage/compare/v0.2.0...v0.3.0) (2026-07-17)


### Features

* expose fetchSource via ./fetch subpath and add transient notModified 304 marker ([#13](https://github.com/kontourai/forage/issues/13)) ([d900e1c](https://github.com/kontourai/forage/commit/d900e1cf6b71b7e7f4b6d8df4f816b02346bb2b6))

## [0.2.0](https://github.com/kontourai/forage/compare/v0.1.0...v0.2.0) (2026-07-14)


### Features

* export guarded single-URL fetch surface via ./egress subpath ([#11](https://github.com/kontourai/forage/issues/11)) ([47cc8df](https://github.com/kontourai/forage/commit/47cc8df4597380a8c3b5df5595c5b7318d41b175))

## 0.1.0 (2026-07-14)


### Features

* MVP crawler — frontier + SSRF-pinned egress + replay (forage[#1](https://github.com/kontourai/forage/issues/1)) ([45e104a](https://github.com/kontourai/forage/commit/45e104ad00802b20a13fa949fba2462cb11f0702))
* sitemap-first discovery (forage[#2](https://github.com/kontourai/forage/issues/2)) ([7304e1b](https://github.com/kontourai/forage/commit/7304e1b38fd6613ba9475d57ac43c1decdb3e3b0))
* adaptive render via DNS-pinned browser transport (forage[#3](https://github.com/kontourai/forage/issues/3)) ([f1e0bae](https://github.com/kontourai/forage/commit/f1e0bae48a6e65d29651c504c2d49a5eb4be4b83))


### Maintenance

* release initial forage as 0.1.0 ([60b742a](https://github.com/kontourai/forage/commit/60b742aa68bbb7c3965da754bf963b9597990614))
