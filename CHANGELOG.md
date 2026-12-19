# Changelog

## Unreleased

Process exit stays 1. Codes 2-5 are reserved and not emitted. `--json` config-load failures use `missing_config` or `config_invalid`. HTTP 401 is `auth_required`, 404 is `not_found`. See `elastic help exit-codes`. Relates to #634.

## [0.10.1](https://github.com/elastic/cli/compare/v0.10.0...v0.10.1) (2026-12-19)


### Bug Fixes

* **kibana:** Remove support for Kibana space IDs from several APIs ([#876](https://github.com/elastic/cli/issues/876)) ([9277eb0](https://github.com/elastic/cli/commit/9277eb077ad01c94dbd0e963c073f33e0ad54463))

## [0.10.0](https://github.com/elastic/cli/compare/v0.9.0...v0.10.0) (2026-12-17)


### Features

* **kb:** Support for injecting space IDs in a /s/&lt;space&gt; path prefix ([#864](https://github.com/elastic/cli/issues/864)) ([ebb68b3](https://github.com/elastic/cli/commit/ebb68b3fc5635999fcde8baf0dd76e05a2e46cfa))


### Bug Fixes

* Use spec text for disconnect warning ([#867](https://github.com/elastic/cli/issues/867)) ([19d6b18](https://github.com/elastic/cli/commit/19d6b18919a16f0011312fd22499ac1b8262f67c))

## [0.9.0](https://github.com/elastic/cli/compare/v0.8.0...v0.9.0) (2026-12-15)


### Features

* Add cloud connected commands ([#863](https://github.com/elastic/cli/issues/863)) ([481d08c](https://github.com/elastic/cli/commit/481d08c1cb69a3881715f7edec0a09b48b490889))
* **config:** Infer counterpart Kibana/Elasticsearch URL on context add ([#852](https://github.com/elastic/cli/issues/852)) ([4110950](https://github.com/elastic/cli/commit/4110950e6d94535b58d41ebbdb4472c0356a7844))
* **docs:** Add elastic docs api commands ([#825](https://github.com/elastic/cli/issues/825)) ([55cd58e](https://github.com/elastic/cli/commit/55cd58e4418f8e3a7facc52c41514a61428cc3d8))


### Bug Fixes

* **es:** Reject unknown top-level body keys instead of dropping them ([#862](https://github.com/elastic/cli/issues/862)) ([a2b37ef](https://github.com/elastic/cli/commit/a2b37ef749a698de38b8bcb55d20e4997894374e))
* Send value-or-list query params as repeated keys in Kibana commands ([#854](https://github.com/elastic/cli/issues/854)) ([d9c6dca](https://github.com/elastic/cli/commit/d9c6dcaf42493f43f9aa4c1c49e325083ffb6b81))

## [0.8.0](https://github.com/elastic/cli/compare/v0.7.0...v0.8.0) (2026-12-07)


### Features

* **cli:** Emit Claude plugin hint ([#827](https://github.com/elastic/cli/issues/827)) ([e4f3ad1](https://github.com/elastic/cli/commit/e4f3ad1c761063026cb3a88e7df6326ff70536ef))
* **cloud:** Auto ops commands ([#849](https://github.com/elastic/cli/issues/849)) ([30c69b2](https://github.com/elastic/cli/commit/30c69b2240e51ef327e754a3da799b5a9162b0b2))
* **docs:** Replace marked-terminal with a custom marked renderer ([#791](https://github.com/elastic/cli/issues/791)) ([bfedaad](https://github.com/elastic/cli/commit/bfedaadba26bad13bc7deb6b286d3f741482e0b7))
* Lock context against override flags ([#718](https://github.com/elastic/cli/issues/718)) ([6430865](https://github.com/elastic/cli/commit/6430865573c86ddc0aaa1076a8f8e729cbcedb79))
* **nightshift:** Add `elastic nightshift ask` on top of the generated chat message command ([#794](https://github.com/elastic/cli/issues/794)) ([4b75c9f](https://github.com/elastic/cli/commit/4b75c9f64e6a0f998e3eea382ce3284cc2f585ca))


### Bug Fixes

* **cli:** Pass global config flags to extension dispatch ([#782](https://github.com/elastic/cli/issues/782)) ([327b86c](https://github.com/elastic/cli/commit/327b86c45e64aedd5413cd8bbfe041d7e02f33e7))
* **cli:** Run extension help ([#808](https://github.com/elastic/cli/issues/808)) ([18e73c9](https://github.com/elastic/cli/commit/18e73c971d544e02643d1d0023f6e67cc31942cf))
* **cli:** Use typed HTTP errors and report Kibana/Cloud connection failures ([#781](https://github.com/elastic/cli/issues/781)) ([a634ac5](https://github.com/elastic/cli/commit/a634ac57dc40e223848d5f320b9eb1a79cadf484)), closes [#729](https://github.com/elastic/cli/issues/729)
* **config:** Probe secret-tool without --version ([#826](https://github.com/elastic/cli/issues/826)) ([fa88f03](https://github.com/elastic/cli/commit/fa88f033052a6a1b6e5af06f211d8ac92b6fffaa))
* **config:** Quote temp file path when launching editor for context edit ([#778](https://github.com/elastic/cli/issues/778)) ([b3fd92d](https://github.com/elastic/cli/commit/b3fd92dba3f52650e12cbe68798fccae75a89cfa))
* **config:** Write to the config file discovery would load ([#779](https://github.com/elastic/cli/issues/779)) ([21eba64](https://github.com/elastic/cli/commit/21eba649d2dee850e014ad6db0a8aefef4c82d0e))
* **docs:** Stop sending the docs API cookie ([#829](https://github.com/elastic/cli/issues/829)) ([b7db015](https://github.com/elastic/cli/commit/b7db015a052b39caa45f57b5d6ace731510d82df))
* **es:** Add flags to nodes stats command ([66ab837](https://github.com/elastic/cli/commit/66ab837733a743410cc05db8470fa32802d94e2d))
* **es:** Added prometheus label-values and labels commands with full parameters ([66ab837](https://github.com/elastic/cli/commit/66ab837733a743410cc05db8470fa32802d94e2d))
* **es:** Include helper commands in schema ([#814](https://github.com/elastic/cli/issues/814)) ([8201614](https://github.com/elastic/cli/commit/8201614d6f287e5b5c883a9a9ac82d2d630094dd))
* **kibana:** Follow only same-origin redirects in the Kibana client ([#780](https://github.com/elastic/cli/issues/780)) ([15f97b3](https://github.com/elastic/cli/commit/15f97b3d648947030609a010cdf0059469670f90))
* **kibana:** Rename inference `chat-completion` flag ([66ab837](https://github.com/elastic/cli/commit/66ab837733a743410cc05db8470fa32802d94e2d))
* **kibana:** Rename SLO commands ([66ab837](https://github.com/elastic/cli/commit/66ab837733a743410cc05db8470fa32802d94e2d))
* Unblock macos release signing ([#774](https://github.com/elastic/cli/issues/774)) ([14e3de7](https://github.com/elastic/cli/commit/14e3de7e5b067137c35fcf83eeed23d260dc859f))
* Unify request routing across the ES, Kibana, and Cloud builders ([#786](https://github.com/elastic/cli/issues/786)) ([98e483f](https://github.com/elastic/cli/commit/98e483fda8faf8b9e88d29a154a692679a4f4039))


### Performance Improvements

* **docs:** Lazy-load markdown renderer ([#790](https://github.com/elastic/cli/issues/790)) ([e545174](https://github.com/elastic/cli/commit/e5451746e585830b0d8c7a8b725498c700fcc334)), closes [#732](https://github.com/elastic/cli/issues/732)

## [0.7.0](https://github.com/elastic/cli/compare/v0.6.0...v0.7.0) (2026-10-15)


### Features

* Add + fix APIs using latest schema definitions ([#768](https://github.com/elastic/cli/issues/768)) ([6bf7018](https://github.com/elastic/cli/commit/6bf701850ff99ab27881e088211e019626fb4f57))
* Add cli container image ([#770](https://github.com/elastic/cli/issues/770)) ([64b9563](https://github.com/elastic/cli/commit/64b9563af20b8f9989f7cafd5f16bb09d211c95b))
* Auto-detect Elasticsearch and Kibana version ([#769](https://github.com/elastic/cli/issues/769)) ([c1fb244](https://github.com/elastic/cli/commit/c1fb2441b1cab500449d870fa4f2ead9bb6bf66c))
* Basic multi-version support for 9.x versions of Elasticsearch and Kibana ([#706](https://github.com/elastic/cli/issues/706)) ([67fe82b](https://github.com/elastic/cli/commit/67fe82b4d80125ddf7ff8c05b4c53ae108e8ae5f))


### Bug Fixes

* **agent-env:** Normalize versioned AI_AGENT to known agent id ([#765](https://github.com/elastic/cli/issues/765)) ([e7417f6](https://github.com/elastic/cli/commit/e7417f628ba5ccc29fd05bac542445c774c58a8a))
* **config-resolver:** Enforce file size cap on bytes read ([#754](https://github.com/elastic/cli/issues/754)) ([2387180](https://github.com/elastic/cli/commit/2387180484cb0c7c8f5a85b5258eb5faa41239e9))
* **config:** Classify missing config by errno, not message text ([#755](https://github.com/elastic/cli/issues/755)) ([484789e](https://github.com/elastic/cli/commit/484789edc15326ba06a9890e1b0518488d1f2a70))
* **config:** Invoke icacls without a shell ([#759](https://github.com/elastic/cli/issues/759)) ([35bb5e9](https://github.com/elastic/cli/commit/35bb5e9e5f3a805852d073023966bd727a1676e8))
* **config:** Key the loadConfig cache on its options ([#756](https://github.com/elastic/cli/issues/756)) ([b189977](https://github.com/elastic/cli/commit/b189977ce7b88de557f0618c3717d561f37ebec1))
* Drop notice regen on pull requests ([#720](https://github.com/elastic/cli/issues/720)) ([e88bfa6](https://github.com/elastic/cli/commit/e88bfa6ccba4a1ff8f7a7fa4a6650be699f34a4b))
* **es:** Use exact loopback host check for plaintext warning ([#760](https://github.com/elastic/cli/issues/760)) ([cf119ab](https://github.com/elastic/cli/commit/cf119abe21321de9da2b138af473a80086fcb838))
* **es:** Use GET for bodyless requests to endpoints that accept it ([b040afd](https://github.com/elastic/cli/commit/b040afdc24192542f02fc197d4227a1acd253d84))
* **kb:** Return structured error when request building fails ([#757](https://github.com/elastic/cli/issues/757)) ([cf52649](https://github.com/elastic/cli/commit/cf52649c4d12eb55d048002e421bd3e6cbe3a1d0))
* Merge duplicate learn more headings ([#711](https://github.com/elastic/cli/issues/711)) ([6e76ee4](https://github.com/elastic/cli/commit/6e76ee43daf4daaeef542e6bcfaa3c9c0f22e5c1))
* Point agent env export at dist ([#712](https://github.com/elastic/cli/issues/712)) ([e2f1e2c](https://github.com/elastic/cli/commit/e2f1e2cc03e6d1ebabf993beda1ef5d5262cf84f))
* Reject invalid json object flags ([#717](https://github.com/elastic/cli/issues/717)) ([64f43f8](https://github.com/elastic/cli/commit/64f43f80979d49931c79a5cd08da97ee0659bf32))
* Verify nvm and jq download hashes ([#721](https://github.com/elastic/cli/issues/721)) ([2b732dc](https://github.com/elastic/cli/commit/2b732dc039b54160928027946ac7af8392ab3dc9))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @elastic/agent-env bumped from 0.1.1 to 0.1.2
    * @elastic/config-resolver bumped from 0.1.2 to 0.1.3

## [0.6.0](https://github.com/elastic/cli/compare/v0.5.0...v0.6.0) (2026-10-01)


### Features

* Add --no-validate escape hatch to skip input validation ([#694](https://github.com/elastic/cli/issues/694)) ([52bbad7](https://github.com/elastic/cli/commit/52bbad7e09e1a8afa1e1f17b594e4b0774a1ed85))
* Add help topics for formatting environment and exit codes ([#671](https://github.com/elastic/cli/issues/671)) ([7801f7f](https://github.com/elastic/cli/commit/7801f7fbc1e48e4210d6ba958375db860c1143c3))
* Add powershell completion ([#682](https://github.com/elastic/cli/issues/682)) ([435a1af](https://github.com/elastic/cli/commit/435a1af1b487da3268638fc162994b929548fedb))
* Complete output fields and enum flags ([#683](https://github.com/elastic/cli/issues/683)) ([63b3945](https://github.com/elastic/cli/commit/63b3945e7bd032f28603d95cdef1ad5ce0c88def))
* Document and stabilize exit codes ([#676](https://github.com/elastic/cli/issues/676)) ([11974da](https://github.com/elastic/cli/commit/11974da0ac489397e545b213599d23a7f0f180f3))
* Suggest closest command on typo ([#666](https://github.com/elastic/cli/issues/666)) ([097832f](https://github.com/elastic/cli/commit/097832faa0b4455d60de85e56852fae8dfcfb0ff))


### Bug Fixes

* Add agent environment details to telemetry ([#667](https://github.com/elastic/cli/issues/667)) ([493053b](https://github.com/elastic/cli/commit/493053bb58ccc0a9903a3fa99ffb38d42a0856f1))
* Drop repair loop bot commit cap ([#685](https://github.com/elastic/cli/issues/685)) ([59057ae](https://github.com/elastic/cli/commit/59057ae62a2333b97b6e1de82916c405e0a5066c))
* **es:** Non-JSON error responses report 'Body is unusable' instead of HTTP status ([#687](https://github.com/elastic/cli/issues/687)) ([d975706](https://github.com/elastic/cli/commit/d975706023bc6bf5b5651ff8311f1f5f54fb7fe0))
* Hint auth failures at status ([#680](https://github.com/elastic/cli/issues/680)) ([1c20429](https://github.com/elastic/cli/commit/1c20429de1b1cc106c1ea042712986a8a63cf41c))
* Name cloud missing config next command ([#679](https://github.com/elastic/cli/issues/679)) ([4aa0437](https://github.com/elastic/cli/commit/4aa04375a14655b64ed79007798e362a564889d6))
* Name flags when prompt has no tty ([#678](https://github.com/elastic/cli/issues/678)) ([953576e](https://github.com/elastic/cli/commit/953576e9e86515ef093975804882b9e012572a8e))
* Name the next command on missing config ([#674](https://github.com/elastic/cli/issues/674)) ([8c51dd4](https://github.com/elastic/cli/commit/8c51dd41528086659099dfdca8693107d62026d4))
* Parse cloud errors and name next command ([#681](https://github.com/elastic/cli/issues/681)) ([4424ee8](https://github.com/elastic/cli/commit/4424ee80ba6f0ce25c05025948f034bdd7ac49fb))
* Pin @elastic/schemas to an exact version ([#704](https://github.com/elastic/cli/issues/704)) ([b0721c8](https://github.com/elastic/cli/commit/b0721c8655e20c5293ed441f9a966ecb1ddb2131))
* Print nothing for empty cat text ([#661](https://github.com/elastic/cli/issues/661)) ([28cc49f](https://github.com/elastic/cli/commit/28cc49f3a21423d2ecdea67a488b04489e210622))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @elastic/agent-env bumped from 0.1.0 to 0.1.1
    * @elastic/config-resolver bumped from 0.1.1 to 0.1.2

## [0.5.0](https://github.com/elastic/cli/compare/v0.4.0...v0.5.0) (2026-09-10)


### Features

* Add optional config to disable anonymous telemetry ([#607](https://github.com/elastic/cli/issues/607)) ([fef4082](https://github.com/elastic/cli/commit/fef4082bd8a850a3d8e0b2279a9daf3cffd2f7f6))
* Upgrade @elastic/schemas to 0.7.2 ([#605](https://github.com/elastic/cli/issues/605)) ([eb991a6](https://github.com/elastic/cli/commit/eb991a6b1fa51eb0529d6d010db69f4f33970cbc))


### Bug Fixes

* Add missing organization_id param to some Kibana APIs ([eb991a6](https://github.com/elastic/cli/commit/eb991a6b1fa51eb0529d6d010db69f4f33970cbc))
* Bump @elastic/schemas to 0.7.1 ([#571](https://github.com/elastic/cli/issues/571)) ([75f7f6a](https://github.com/elastic/cli/commit/75f7f6a5a4511166228ec0154c237d4904398114))
* Decode yaml and ndjson kb responses ([#602](https://github.com/elastic/cli/issues/602)) ([763634d](https://github.com/elastic/cli/commit/763634dcec05a592196759576368c03bf0077061))
* Fail fast on empty captured setup vars ([#608](https://github.com/elastic/cli/issues/608)) ([39812a9](https://github.com/elastic/cli/commit/39812a97e16cd46316acba47c7165922c23fbb9b))
* Keep keychain secret off argv ([#621](https://github.com/elastic/cli/issues/621)) ([16e388e](https://github.com/elastic/cli/commit/16e388e422ab0616357da2d5431976c225c2a9d4))
* **kibana:** Allow same-origin request redirects ([#565](https://github.com/elastic/cli/issues/565)) ([f892744](https://github.com/elastic/cli/commit/f892744f10985b7824e9dd158f1fc5cfb9b1a40e))
* **kibana:** Send an empty object when no body is provided on POST, PUT, PATCH and DELETE ([#586](https://github.com/elastic/cli/issues/586)) ([8917ae5](https://github.com/elastic/cli/commit/8917ae599ddb916953128b75991ae7c988a3d5cb))
* Point cloud ci at public qa api ([#583](https://github.com/elastic/cli/issues/583)) ([a1f92bd](https://github.com/elastic/cli/commit/a1f92bdc1db4c7d90b8ecd234215d896afd6c175))
* **status:** Handle Serverless Elasticsearch in `elastic status` ([#398](https://github.com/elastic/cli/issues/398)) ([1ba5d87](https://github.com/elastic/cli/commit/1ba5d87912a5ece2c0a4306100d1c164299b0987))
* Support YAML as a possible response content-type ([#565](https://github.com/elastic/cli/issues/565)) ([f892744](https://github.com/elastic/cli/commit/f892744f10985b7824e9dd158f1fc5cfb9b1a40e))
* Use correct names for Kibana Cases API commands ([eb991a6](https://github.com/elastic/cli/commit/eb991a6b1fa51eb0529d6d010db69f4f33970cbc))
* Wrap scalar array flags ([#598](https://github.com/elastic/cli/issues/598)) ([e52eae8](https://github.com/elastic/cli/commit/e52eae8375467e97acad8fb591f1f14df8da6152))

## [0.4.0](https://github.com/elastic/cli/compare/v0.3.0...v0.4.0) (2026-08-21)


### Features

* **factory:** Add --yes confirmation guard for destructive commands ([#537](https://github.com/elastic/cli/issues/537)) ([07d27ac](https://github.com/elastic/cli/commit/07d27ac284c83439969cf65c12f68dcf6f871f11))
* Load json filenames from schema manifests ([#557](https://github.com/elastic/cli/issues/557)) ([4cf1a22](https://github.com/elastic/cli/commit/4cf1a22a6d0f91d74d92658e78ec89029237a50c))


### Bug Fixes

* Binaries ([#556](https://github.com/elastic/cli/issues/556)) ([db973d9](https://github.com/elastic/cli/commit/db973d9d448a0d3c3e53d5d56fe2d3af4b0bc1ed))
* **ci:** Write Cloud config to 0600 temp file with cleanup trap ([#536](https://github.com/elastic/cli/issues/536)) ([e4f407c](https://github.com/elastic/cli/commit/e4f407c9c728db7f1a79e6729da8b3f534a6bb2f))
* **cli:** Parse `post-agent-builder-converse-async` SSE responses ([#548](https://github.com/elastic/cli/issues/548)) ([f09b10e](https://github.com/elastic/cli/commit/f09b10ee6e9a365dcd786258ed073caf6f83eacd))
* **cli:** Report mistyped subcommand before options ([#504](https://github.com/elastic/cli/issues/504)) ([477bbd9](https://github.com/elastic/cli/commit/477bbd92318c641407b147187f85579569efd085))
* **cloud:** Redact credential responses unless --show-credentials is passed ([#533](https://github.com/elastic/cli/issues/533)) ([759470b](https://github.com/elastic/cli/commit/759470b4c70e35bc300272bce411452426d0b4a4))
* Disambiguate colliding version schema flags ([#561](https://github.com/elastic/cli/issues/561)) ([749bcb9](https://github.com/elastic/cli/commit/749bcb9ce2447c51ef5caab5cc1c6f111bfbb04c))
* **docs:** Correct version command schema and config nav hierarchy ([#555](https://github.com/elastic/cli/issues/555)) ([8103cd4](https://github.com/elastic/cli/commit/8103cd48940d468491c610b9852842f7d7fbc86e))
* **docs:** Remove frontmatter from cli/index.md rendered as body text ([#558](https://github.com/elastic/cli/issues/558)) ([5018375](https://github.com/elastic/cli/commit/501837557df208a2e3b3cf8e25d3d7854ea6eccc))
* **es:** Clarify bulk ingest source format is decorative ([#521](https://github.com/elastic/cli/issues/521)) ([91f261c](https://github.com/elastic/cli/commit/91f261cab75cd2ad32bcba4286f98d12de2ef341))
* **es:** Reject empty, dot, dotdot path segments ([#522](https://github.com/elastic/cli/issues/522)) ([1a317ce](https://github.com/elastic/cli/commit/1a317ce98d91e707fe1fb74485c7b21d7e99822c))
* **extension:** Add --ignore-scripts to npm install and update calls ([#539](https://github.com/elastic/cli/issues/539)) ([4dc87ca](https://github.com/elastic/cli/commit/4dc87caadee30b665bcca442afa6a6fbd88744bf))
* **extension:** Resolve symlinks in containment check ([#523](https://github.com/elastic/cli/issues/523)) ([db5fea8](https://github.com/elastic/cli/commit/db5fea8d75c2d078acd625f24f9d201ea31a1632))
* **extension:** Scrub ambient credentials from extension subprocess environment ([#538](https://github.com/elastic/cli/issues/538)) ([7950cb0](https://github.com/elastic/cli/commit/7950cb078ff01cb2e45cde58aeee7be30c74e96c))
* **release:** Pin packaging tools and remove cache from release workflow ([#526](https://github.com/elastic/cli/issues/526)) ([7db2ce3](https://github.com/elastic/cli/commit/7db2ce3a5f2a22efe8c42442e9ff5b1cd86f7dd7))
* **secret-store:** Pass secrets via stdin instead of argv on macOS and Windows ([#534](https://github.com/elastic/cli/issues/534)) ([0d304a2](https://github.com/elastic/cli/commit/0d304a239277a4f4eb09db16cbc6126edb4bd321))
* Tolerate sigpipe truncating large ai review diffs ([#547](https://github.com/elastic/cli/issues/547)) ([abcfcee](https://github.com/elastic/cli/commit/abcfcee4aaaf3e83a48d3c1c56bde9cf07c4608f))
* Upgrade @elastic/schemas to 0.6.2 ([#531](https://github.com/elastic/cli/issues/531)) ([a9c1a64](https://github.com/elastic/cli/commit/a9c1a64a32f4266e6f133102b2296d29a69bb98c))
* Validate name and use registry path in uninstallExtension ([#527](https://github.com/elastic/cli/issues/527)) ([e7db6ae](https://github.com/elastic/cli/commit/e7db6aec069c38a884fe59c679efcaac63d22ec6))
* Warn to stderr when secrets passed as CLI flags ([#535](https://github.com/elastic/cli/issues/535)) ([82cae94](https://github.com/elastic/cli/commit/82cae944a53ff3e2bbfb971b3bf6d78420c19c38))

## [0.3.0](https://github.com/elastic/cli/compare/v0.2.0...v0.3.0) (2026-08-10)


### Features

* **completion:** Complete context names for positional args ([#424](https://github.com/elastic/cli/issues/424)) ([3883800](https://github.com/elastic/cli/commit/388380053e4b56c15b7b18efda83d9a539ea6438))
* **docs:** Experimental gate for search/ask, positional args, remove chat ([#457](https://github.com/elastic/cli/issues/457)) ([ef2fbdb](https://github.com/elastic/cli/commit/ef2fbdbe48d6f79e08180ec68c6a753c213065bc))
* **helpers:** Streaming bulk-ingest with bounded memory ([#495](https://github.com/elastic/cli/issues/495)) ([4a39007](https://github.com/elastic/cli/commit/4a39007ea3b6de3c03f98af9f80469e11bd75524))


### Bug Fixes

* Add explicit permissions to GitHub Actions workflows ([#414](https://github.com/elastic/cli/issues/414)) ([252fd44](https://github.com/elastic/cli/commit/252fd44953ffe86ae19a1af8f78fd65c07b3da04))
* **ci:** Switch ai workflows to openrouter ([#506](https://github.com/elastic/cli/issues/506)) ([4b0534c](https://github.com/elastic/cli/commit/4b0534c7bec0f20e11dd2851f30a64144b523b4f))
* **ci:** Use node-version instead of missing .nvmrc ([8d84d45](https://github.com/elastic/cli/commit/8d84d4500e0e6a293da6357f0ecd63bc1ecdfbb7))
* **cli:** Show banner on --help to match bare `elastic` output ([#391](https://github.com/elastic/cli/issues/391)) ([cb4becd](https://github.com/elastic/cli/commit/cb4becd1ef7818dbff23fe240e302402ee4e37aa))
* **deps:** Update dependency commander to v15 ([#410](https://github.com/elastic/cli/issues/410)) ([7a8056f](https://github.com/elastic/cli/commit/7a8056ffd4c6d2b0ab3f81bd23658744cff97662))
* **deps:** Update dependency csv-parse to v7 ([#469](https://github.com/elastic/cli/issues/469)) ([b23be14](https://github.com/elastic/cli/commit/b23be144ecb1a7996deb39e98319e9f41ecbb095))
* **es:** Accept REST-style bodies for index and create ([#493](https://github.com/elastic/cli/issues/493)) ([2f2ac2f](https://github.com/elastic/cli/commit/2f2ac2fb5a645fd14918fafa67bf0bc0ac8e7f13))
* Expose --name and --region-id flags on project create ([#476](https://github.com/elastic/cli/issues/476)) ([f8a7869](https://github.com/elastic/cli/commit/f8a7869af3c92dae3e2b8c0e61ac33e5b4adb870))
* **factory:** Handle EAGAIN/EBADF from stdin in non-blocking environments ([#318](https://github.com/elastic/cli/issues/318)) ([14a22ef](https://github.com/elastic/cli/commit/14a22ef8c8fa5f66508b36f0bdfa8d5cf37b60cd)), closes [#311](https://github.com/elastic/cli/issues/311)
* **factory:** Route JSON validation error through commander writeErr on Node.js 22 ([#444](https://github.com/elastic/cli/issues/444)) ([38fdb26](https://github.com/elastic/cli/commit/38fdb2647cd3a76bfeaa1016c29b34a9682b7c8d))
* **factory:** Route stderr writes through configureOutput ([#502](https://github.com/elastic/cli/issues/502)) ([ea9a7df](https://github.com/elastic/cli/commit/ea9a7dfe977ebc4bfb90ceadb434172641c20958))
* Hide --input-file and --dry-run on no-input read-only commands ([#487](https://github.com/elastic/cli/issues/487)) ([c98f210](https://github.com/elastic/cli/commit/c98f21047a52fd3cd0d36e98e3818292ec05e53e))
* Human-readable text output for simple commands ([#419](https://github.com/elastic/cli/issues/419)) ([c35bce4](https://github.com/elastic/cli/commit/c35bce42e42ba164bfdd022f7a2c460f47b53d3a))
* Improve performance of config resolver ([#478](https://github.com/elastic/cli/issues/478)) ([bddf491](https://github.com/elastic/cli/commit/bddf491670410c8fe439ec5f1b12cb99b2a74498))
* Migrate internal schemas package to npm-hosted package ([#472](https://github.com/elastic/cli/issues/472)) ([906150b](https://github.com/elastic/cli/commit/906150b77d4e2c913376515623756696fc5c710c))
* Wire up serverless profile to block stack-only ES namespaces ([#475](https://github.com/elastic/cli/issues/475)) ([77c7369](https://github.com/elastic/cli/commit/77c73691c5310e49bbd47dfab6eb8de2eb428eeb))


### Performance Improvements

* Small tweaks and lazy-loading to improve --help performance ([#400](https://github.com/elastic/cli/issues/400)) ([223fdd3](https://github.com/elastic/cli/commit/223fdd345852e09e816f0d75feb87285a8335fb4))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @elastic/config-resolver bumped from * to 0.1.1

## [0.2.0](https://github.com/elastic/cli/compare/v0.1.1...v0.2.0) (2026-05-29)


### Features

* **cli:** Add elastic status command to verify connectivity and auth ([#362](https://github.com/elastic/cli/issues/362)) ([0f1a63f](https://github.com/elastic/cli/commit/0f1a63fb9f594c45d6db5275af936279fb071623))
* **cli:** Add root version flag ([#334](https://github.com/elastic/cli/issues/334)) ([c2557bf](https://github.com/elastic/cli/commit/c2557bf1e50b34ecb0952c10891e38ee994a0b3f))
* **cli:** Add shell completion for bash, zsh, and fish ([#354](https://github.com/elastic/cli/issues/354)) ([e4afc32](https://github.com/elastic/cli/commit/e4afc32ab8e849bc9a802d49ae584cf583e4b91a))
* Emit CLI structure as argh-schema JSON via `elastic cli-schema` ([#359](https://github.com/elastic/cli/issues/359)) ([9e0371c](https://github.com/elastic/cli/commit/9e0371c81d19f7e05329d9178592da6554b04ccb))
* **es:** Replace @elastic/transport with native fetch EsClient ([#281](https://github.com/elastic/cli/issues/281)) ([929ddd4](https://github.com/elastic/cli/commit/929ddd44ad88def8f0d7b5b4b5816befc9fc7f5d))
* **extension:** Add extension registry store module ([#299](https://github.com/elastic/cli/issues/299)) ([f42593e](https://github.com/elastic/cli/commit/f42593e6bccb8e3f27141e205315cd8bafd693bc))


### Bug Fixes

* Cat APIs were casting JSON objects to string instead of printing text ([#358](https://github.com/elastic/cli/issues/358)) ([04edbe7](https://github.com/elastic/cli/commit/04edbe7a00b86c8fafd194040b5f95dce89e00c4))
* **cli:** Bundle zod to fix `npm install -g` first-run failure ([#340](https://github.com/elastic/cli/issues/340)) ([b8e7280](https://github.com/elastic/cli/commit/b8e728080af7afe888609fb86c9ec2c1d85c0756))
* **codegen:** Wire upstream cli-serverless into cloud codegen ([#355](https://github.com/elastic/cli/issues/355)) ([afe1c35](https://github.com/elastic/cli/commit/afe1c355da1e9e5af815db7e8307a8981bb79c2e))
* **config:** Dedupe inline secret warning ([#364](https://github.com/elastic/cli/issues/364)) ([df9fd5d](https://github.com/elastic/cli/commit/df9fd5dd5dec58cb40e21371565a0a7b9fec775b))
* **deps:** Update dependency yaml to v2.8.4 ([#322](https://github.com/elastic/cli/issues/322)) ([39410e2](https://github.com/elastic/cli/commit/39410e2293e1f8152478e2861aa54608b0cd190f))
* **deps:** Update dependency yaml to v2.9.0 ([#368](https://github.com/elastic/cli/issues/368)) ([a1f9e18](https://github.com/elastic/cli/commit/a1f9e18cb72aefb5af984a6d88ec520667550403))
* **deps:** Update dependency zod to v4.4.3 ([#320](https://github.com/elastic/cli/issues/320)) ([f787796](https://github.com/elastic/cli/commit/f787796834473ca56ba8c1f561e245f6aa643113))
* Duplicate NDJSON content type in bulk ingest ([#363](https://github.com/elastic/cli/issues/363)) ([4cd0970](https://github.com/elastic/cli/commit/4cd09708fa9d4fce170b8007a611f27eba41b903))
* **es:** Accept array _source in search bodies ([#370](https://github.com/elastic/cli/issues/370)) ([51b4bfe](https://github.com/elastic/cli/commit/51b4bfeba9d082cc3edd5fec4fd4683ae6d852be))
* **es:** Full support for shortcut properties ([#372](https://github.com/elastic/cli/issues/372)) ([a72d0bb](https://github.com/elastic/cli/commit/a72d0bb071f86466b4ccb4c2778cffcbd008c3db))
* **es:** Parse --sort &lt;field&gt;:&lt;direction&gt; for body-routed Sort args ([#350](https://github.com/elastic/cli/issues/350)) ([ce0e76a](https://github.com/elastic/cli/commit/ce0e76a042528d565cb71599ad48fd4dcbc385c6)), closes [#330](https://github.com/elastic/cli/issues/330)
* **factory:** Preserve optionality on JSON body field relaxation ([#349](https://github.com/elastic/cli/issues/349)) ([617e035](https://github.com/elastic/cli/commit/617e035aa089ad3f7ebbe9afa2d7180b13f9b588))
* **factory:** Support '-' as stdin sentinel for --input-file ([#337](https://github.com/elastic/cli/issues/337)) ([ad970e0](https://github.com/elastic/cli/commit/ad970e0ab75ec6bb145d09352defb9a286c9c948))
* Flush full JSON schema when stdout is a pipe ([#375](https://github.com/elastic/cli/issues/375)) ([5ac7b5c](https://github.com/elastic/cli/commit/5ac7b5caa8319a09fd67b70be7699e45fb117473))
* **output:** Allow literal-dotted keys in --output-fields paths ([#336](https://github.com/elastic/cli/issues/336)) ([aecf689](https://github.com/elastic/cli/commit/aecf689de6272f871151b6dd8cbce9d6c7414c0e))
* **output:** Error on templated primitives, flip cat APIs to JSON ([#327](https://github.com/elastic/cli/issues/327)) ([#353](https://github.com/elastic/cli/issues/353)) ([da808d8](https://github.com/elastic/cli/commit/da808d89a26c36791a2997f1694961b3c9e534f9))
* **output:** Project --output-fields across array nodes ([#338](https://github.com/elastic/cli/issues/338)) ([28a7a73](https://github.com/elastic/cli/commit/28a7a73f04a1b11e93fdf7a887a9d32d514d7b43))
* Respect --json flag on --help for root and groups ([#373](https://github.com/elastic/cli/issues/373)) ([2297c98](https://github.com/elastic/cli/commit/2297c98d8d78f6e416230e7bf410998eaa9969d1))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @elastic/es-schemas bumped from 1.0.1 to 1.0.2

## [0.1.1](https://github.com/elastic/cli/compare/v0.1.0...v0.1.1) (2026-05-13)


### Bug Fixes

* Bundle workspace deps and add config-resolver to release-please ([#309](https://github.com/elastic/cli/issues/309)) ([39d98c5](https://github.com/elastic/cli/commit/39d98c5666ef5e63cc37c3bc1c7516b1fb3f543b))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @elastic/es-schemas bumped from * to 1.0.1

## 0.1.0 (2026-05-11)


### Features

* `elastic config` command group + credential-safe project create ([#216](https://github.com/elastic/cli/issues/216)) ([fd337ed](https://github.com/elastic/cli/commit/fd337ed01d95c1981f1878bc9589b8bbc462ffa9))
* Add --fields and --template flags for output control ([#220](https://github.com/elastic/cli/issues/220)) ([99f9ebe](https://github.com/elastic/cli/commit/99f9ebe80e5a11a6039e7dc4211d6194207036bb))
* Add bulk-ingest helper command ([#119](https://github.com/elastic/cli/issues/119)) ([422f2e3](https://github.com/elastic/cli/commit/422f2e3cee57cf5b4546744a77cdb70023ddc117))
* Add elastic docs commands (search, ask, chat, read) ([#147](https://github.com/elastic/cli/issues/147)) ([fd447b1](https://github.com/elastic/cli/commit/fd447b18034ff7363c805d9fb7a88cce13637fa0))
* Add external credential resolvers for config values ([#143](https://github.com/elastic/cli/issues/143)) ([e8d98a0](https://github.com/elastic/cli/commit/e8d98a060777d72f71d37e2aa2cb497a99f49e5d))
* Add helper commands foundation ([#118](https://github.com/elastic/cli/issues/118)) ([1761707](https://github.com/elastic/cli/commit/1761707370c56a45c84f7e9f73571c202f5d4916))
* Add msearch helper command ([#127](https://github.com/elastic/cli/issues/127)) ([59e7691](https://github.com/elastic/cli/commit/59e7691959f8e327f6b89a92adb48967cd367c63))
* Add scroll-search helper command ([#123](https://github.com/elastic/cli/issues/123)) ([21573db](https://github.com/elastic/cli/commit/21573db554d69c911b5742ce529c6613f004932c))
* Add secret_service, pass, and credential_manager resolvers ([#152](https://github.com/elastic/cli/issues/152)) ([92e6982](https://github.com/elastic/cli/commit/92e6982a4e5d36f558499595cacde3fd9883bc56))
* **bulk-ingest:** Add CSV input support via --source-format csv ([#286](https://github.com/elastic/cli/issues/286)) ([ef46af6](https://github.com/elastic/cli/commit/ef46af6d2d862d27642ba9424bef914dcb4f12ca))
* Command profiles for deployment-aware API surface filtering ([#284](https://github.com/elastic/cli/issues/284)) ([c3a7226](https://github.com/elastic/cli/commit/c3a7226a3cedaa956ceba364235d0e5dd1eb6616))
* Es-schema module poc  ([#232](https://github.com/elastic/cli/issues/232)) ([61ba1d8](https://github.com/elastic/cli/commit/61ba1d893b5047c27921137f42e798d3a5be61fe))
* **es:** Group top-level commands by domain in help output ([#221](https://github.com/elastic/cli/issues/221)) ([#288](https://github.com/elastic/cli/issues/288)) ([ca5bd83](https://github.com/elastic/cli/commit/ca5bd83987405dd92ee9451bcd8f6b7278287750))
* **helpers:** Add watch command to stream new documents from an index ([#255](https://github.com/elastic/cli/issues/255)) ([#289](https://github.com/elastic/cli/issues/289)) ([b0c8952](https://github.com/elastic/cli/commit/b0c89529857f026249dd3dd781e964f6fb83a0d7))
* Implement elastic sanitize command  ([#233](https://github.com/elastic/cli/issues/233)) ([b4b5ab7](https://github.com/elastic/cli/commit/b4b5ab744a6582f17638d926b573843099eef0f5))
* **kb:** Add Kibana API support with generated command definitions ([#195](https://github.com/elastic/cli/issues/195)) ([adf5b45](https://github.com/elastic/cli/commit/adf5b4505ec5f46040e4e8dd43a407a54bb25ed7))
* **kb:** Add kibana functional tests ([#279](https://github.com/elastic/cli/issues/279)) ([adb6cc7](https://github.com/elastic/cli/commit/adb6cc7a851926ae63c41cc69616ffadf3f10bf5))
* Lazy validation, only resolve expressions for the active context ([#148](https://github.com/elastic/cli/issues/148)) ([77dbd5f](https://github.com/elastic/cli/commit/77dbd5fc7266322ec487ec642965e23b4a8c00a5))
* Namespace restructure per UX proposal ([#229](https://github.com/elastic/cli/issues/229)) ([#282](https://github.com/elastic/cli/issues/282)) ([2e4b877](https://github.com/elastic/cli/commit/2e4b87704f1dc1e68ae90c7280ff8153192be27a))
* Startup banner with Elastic brand colors ([#256](https://github.com/elastic/cli/issues/256)) ([bc6e83a](https://github.com/elastic/cli/commit/bc6e83a25f46091a1c58a75c92e4be5f78e16d9c))


### Bug Fixes

* --input-file should work in non-TTY contexts ([#121](https://github.com/elastic/cli/issues/121)) ([c7e2387](https://github.com/elastic/cli/commit/c7e2387415bbdb4fcb8f0f5008dd8190763addd7))
* Autogenerated code to allow passthrough schemas to prevent Zod field stripping ([#159](https://github.com/elastic/cli/issues/159)) ([1b91960](https://github.com/elastic/cli/commit/1b919602b484d4cf30bf1503cd04f1d925fe7ce4))
* Buffer chunks and return JSON in ask --json mode ([3d14be9](https://github.com/elastic/cli/commit/3d14be96d06af4c90f42642bb9489aa6a51964b0))
* Buffer chunks and return JSON in chat --json mode ([ad620e3](https://github.com/elastic/cli/commit/ad620e3f1b29bbcffbe0749a8a73cb18ed333982))
* Buffer scroll-search documents into single JSON object when --json is active ([#207](https://github.com/elastic/cli/issues/207)) ([d2b4a43](https://github.com/elastic/cli/commit/d2b4a43e599b4bb7dc51e23befdf0173493c70c1))
* Cache early config load to avoid redundant double load ([#206](https://github.com/elastic/cli/issues/206)) ([c32e235](https://github.com/elastic/cli/commit/c32e23516786d45c0311415239389aa2215080c6))
* **ci:** Replace npm install with npm ci in all workflows ([#257](https://github.com/elastic/cli/issues/257)) ([c6beb33](https://github.com/elastic/cli/commit/c6beb33aab17716455f684a85b44c2189992e27f)), closes [#238](https://github.com/elastic/cli/issues/238)
* **ci:** Scope workflow permissions to minimum per-job (ECLI-004) ([#259](https://github.com/elastic/cli/issues/259)) ([df40134](https://github.com/elastic/cli/commit/df401344ff95beee08eb0fdc29bc49425082d809)), closes [#241](https://github.com/elastic/cli/issues/241)
* **codegen:** Emit --json instead of unsupported --format=json ([#194](https://github.com/elastic/cli/issues/194)) ([e6dabee](https://github.com/elastic/cli/commit/e6dabee788f8675b9316a92a8eb66b33bc089e5b)), closes [#192](https://github.com/elastic/cli/issues/192)
* **codegen:** Emit no-op in teardown when every step is skipped ([#190](https://github.com/elastic/cli/issues/190)) ([9245d80](https://github.com/elastic/cli/commit/9245d8080fc8bf6b57550f6bff9067c99f0016d5)), closes [#188](https://github.com/elastic/cli/issues/188)
* **codegen:** Skip assertions that depend on an unmapped do-step ([#191](https://github.com/elastic/cli/issues/191)) ([91c8e34](https://github.com/elastic/cli/commit/91c8e347def8276cccf1368beada76f5010669c0)), closes [#189](https://github.com/elastic/cli/issues/189)
* Ensure global options can appear in any order ([#113](https://github.com/elastic/cli/issues/113)) ([a49b6c0](https://github.com/elastic/cli/commit/a49b6c0910454ba6d2d95bf67701d5a084c51cef))
* Es functional tests ([#196](https://github.com/elastic/cli/issues/196)) ([adefd3a](https://github.com/elastic/cli/commit/adefd3a4f2f009fb2c8554c00445fb6834db9e58))
* Handle repeated CLI flags instead of silently dropping values ([#126](https://github.com/elastic/cli/issues/126)) ([7617c57](https://github.com/elastic/cli/commit/7617c5771d6516dc33a70cae45fa0988ce17521a))
* Incorrect elastic config set suggestion in missing config error ([#129](https://github.com/elastic/cli/issues/129)) ([3da66c7](https://github.com/elastic/cli/commit/3da66c705d939c4ccd9a02a2e73363099c15e37c))
* Keep NOTICE.txt accurate in Renovate PRs and local dev ([#252](https://github.com/elastic/cli/issues/252)) ([#287](https://github.com/elastic/cli/issues/287)) ([362497f](https://github.com/elastic/cli/commit/362497fc3578823ffee80cf452c194927bfd47b6))
* Only allow static config file types ([#114](https://github.com/elastic/cli/issues/114)) ([e7c01b8](https://github.com/elastic/cli/commit/e7c01b88966f2abbc71946a65e5807502bb73631))
* Parsing/destructuring command inputs  ([#130](https://github.com/elastic/cli/issues/130)) ([b8fe57d](https://github.com/elastic/cli/commit/b8fe57d65a7ea7929dbd02e60da83af0455ed1bb))
* Pass cat text responses through without extra newline ([#268](https://github.com/elastic/cli/issues/268)) ([0542d07](https://github.com/elastic/cli/commit/0542d073179dce4d7f76efe84c71f63878665618))
* Pin jq ver in ci ([#209](https://github.com/elastic/cli/issues/209)) ([32ce18b](https://github.com/elastic/cli/commit/32ce18bb73e06c13e966b208e1aa680157be2c4c))
* Print human-readable output for --dry-run without --json ([#117](https://github.com/elastic/cli/issues/117)) ([6763b98](https://github.com/elastic/cli/commit/6763b9805366ce9e197dd490680e9496ec7e0678))
* Render API errors as human-readable messages in text mode ([#153](https://github.com/elastic/cli/issues/153)) ([31ba9bd](https://github.com/elastic/cli/commit/31ba9bd3308fa5e86286e00c543b26691397eb49))
* Restrict config discovery to home directory only ([#142](https://github.com/elastic/cli/issues/142)) ([15435a8](https://github.com/elastic/cli/commit/15435a88ed621440a892ff1e8579a6da80792538))
* Return structured JSON from docs ask/chat when --json is active ([#202](https://github.com/elastic/cli/issues/202)) ([3a5ac96](https://github.com/elastic/cli/commit/3a5ac9607d341ca8fd45e3f3b040a990ee975cac))
* Split CSV into arrays for body-routed union fields ([#167](https://github.com/elastic/cli/issues/167)) ([#214](https://github.com/elastic/cli/issues/214)) ([f6a60f4](https://github.com/elastic/cli/commit/f6a60f428d79976561565dde44dced25ecb68791))
* Surface all config loading errors in preAction hook ([#124](https://github.com/elastic/cli/issues/124)) ([4d10966](https://github.com/elastic/cli/commit/4d10966fc4ec85572403ca647d725b57d20bd4f6))
* Surface best-matching variant for union validation errors ([#172](https://github.com/elastic/cli/issues/172)) ([#213](https://github.com/elastic/cli/issues/213)) ([9bfd3b0](https://github.com/elastic/cli/commit/9bfd3b0ab652441b4e38a04129ade111d91eb751))
* Surface meaningful error messages for connection failures ([#122](https://github.com/elastic/cli/issues/122)) ([844eb0b](https://github.com/elastic/cli/commit/844eb0ba466bca05fea4e9c1a088393138bacc8c))
* Update readme, cloud bugs ([#131](https://github.com/elastic/cli/issues/131)) ([8004b93](https://github.com/elastic/cli/commit/8004b9383ba350c2ba30d2cd0fead78cd74bdd97))
* Use passthrough instead of strict for input schemas  ([#223](https://github.com/elastic/cli/issues/223)) ([edd0609](https://github.com/elastic/cli/commit/edd06091e3b79de7a2f6ef31421b9702a2f337eb))
* Use POST instead of PUT for es index when --id is absent ([#203](https://github.com/elastic/cli/issues/203)) ([ec02393](https://github.com/elastic/cli/commit/ec0239360c90f3a411f9f1bcb49ca78daa502c57))
* Use URL parser for loopback check in HTTP clients ([#267](https://github.com/elastic/cli/issues/267)) ([88bee47](https://github.com/elastic/cli/commit/88bee4718b6f0fb647ac3496deae84042e7bae06))
* Validate required schema fields when no input is provided ([#125](https://github.com/elastic/cli/issues/125)) ([6ace544](https://github.com/elastic/cli/commit/6ace544ffcc9d9575d8de43d10e4f051b46bd2ac))
* Wrap scroll-search --query value under "query" in request body ([#215](https://github.com/elastic/cli/issues/215)) ([60e9c45](https://github.com/elastic/cli/commit/60e9c450b5120f5a8a6c6e69f830cdb47a9d29a4)), closes [#169](https://github.com/elastic/cli/issues/169)
* Write error results to stderr and exit non-zero ([#120](https://github.com/elastic/cli/issues/120)) ([ff7beca](https://github.com/elastic/cli/commit/ff7becafd1aa0ff152cae17538f57956283a6ec4))


### Performance Improvements

* **es:** Lazy-load ES schemas per endpoint to cut startup heap ([#171](https://github.com/elastic/cli/issues/171)) ([#218](https://github.com/elastic/cli/issues/218)) ([e57920d](https://github.com/elastic/cli/commit/e57920dbd8667d65aa6dc17b03bb5136c3cf3b06))
* **es:** Warn when --json is used with unbounded --max-docs in scroll-search ([#249](https://github.com/elastic/cli/issues/249)) ([9cfa147](https://github.com/elastic/cli/commit/9cfa147f941354691fc27f9755b81baafc1098a1))
* **kb:** Lazy-load KB schemas per namespace/endpoint ([#251](https://github.com/elastic/cli/issues/251)) ([#266](https://github.com/elastic/cli/issues/266)) ([1197e58](https://github.com/elastic/cli/commit/1197e58d6423a9b6ad67cf027bb5e857a573924a))


### Reverts

* Remove config cache fix (will re-land as PR [#163](https://github.com/elastic/cli/issues/163)) ([916006e](https://github.com/elastic/cli/commit/916006eeab9675a426424c1c903a6f6949281a89))
* Remove docs ask/chat --json buffer commits (will re-land as PR) ([59c7a18](https://github.com/elastic/cli/commit/59c7a18f666644bcb804066752e213886c204da9))
* Remove index PUT/POST fix (will re-land as PR [#168](https://github.com/elastic/cli/issues/168)) ([b594e25](https://github.com/elastic/cli/commit/b594e25dcb7324dde493d1178426d8247cf9211f))
