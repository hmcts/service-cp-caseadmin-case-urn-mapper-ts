# Commit ID map: history rewrite of 10 December 2026

This repository's history was rewritten on 10 December 2026. Every commit ID changed as a result. Reports and notes written before that date cite the old IDs. This table maps each old ID to its new one, so those references can still be followed.

| Date | Old ID | New ID | Subject |
|---|---|---|---|
| 2026-10-19 | `e5fd3ba6b4` | `9fa5d33c2e` | TypeScript port of service-cp-caseadmin-case-urn-mapper with Java comparison |
| 2026-10-20 | `a5b0a62ff8` | `8872a64ad6` | Order cache writes and validate the backend reply as Jackson does |
| 2026-11-30 | `cc7fcba6c0` | `c8c81441af` | Update undici and fastify to patched releases; audit production dependencies in CI |
| 2026-11-30 | `61f287f1a1` | `9b7dabfc77` | Add a backend-reply parity script for Java and TS |
| 2026-11-30 | `23883c634a` | `bd321a01c6` | Read createdAt exactly as Jackson's InstantDeserializer does |
| 2026-11-30 | `2a299d7f82` | `1ddfdb356a` | Describe the nullable fields in the OpenAPI spec and check every status |
| 2026-11-30 | `4a72cdfe6e` | `ad0d5ce53f` | Log startup failures as FATAL: install process handlers before loading config |
| 2026-11-30 | `1a67ac5564` | `95a6051744` | Follow backend redirects only within the backend's origin |
| 2026-11-30 | `2c2e581a1a` | `c8365b2263` | Return a status text, not internal error detail, for server and backend errors |
| 2026-11-30 | `8a4e82107a` | `b021a237ba` | Bound the mapping cache: expire entries and cap its size |
| 2026-11-30 | `2fe7777b73` | `64b3f2971b` | Record Java/TS parity runs for main and ms05-review |
| 2026-11-30 | `49996a283c` | `818d45ac84` | Document the MS05 review response and update the README for ms05-review |
| 2026-11-30 | `6f3ac2552f` | `c4722d0fc4` | Remove a stray Vitest report from the previous commit; ignore .vitest |
| 2026-11-30 | `a96bc6378b` | `e53517c096` | Record the branch's CI runs, including the failed format check |
| 2026-11-30 | `ad43e92c25` | `abb7a150f1` | Pin, repeat and load-check the benchmark for the Linux run |
| 2026-12-01 | `5f4b5d6bb2` | `d3e88beb04` | Benchmark Java, TS main and TS ms05-review on Linux (30 Nov 2026) |
| 2026-12-01 | `a78a5dec2b` | `b5bb015fb6` | Describe the new branch layout: main has the code review applied, parity is like-for-like |
| 2026-12-02 | `8d3c8ce70f` | `8f766065d2` | Keep cache ordering across LRU eviction while lookups are in flight |
| 2026-12-02 | `c7f6d0ea41` | `b1b6022134` | Update cross-spawn to 7.1.2 and audit dev dependencies in CI |
| 2026-12-02 | `4cd91cc32d` | `b0d8fa75ac` | Reject negative year zero and check the resolved instant's range |
| 2026-12-02 | `60e91e44b0` | `2c64ea60ad` | Compare createdAt reading directly with the Java service's Jackson |
| 2026-12-02 | `a2abb1f08e` | `625b54ea8f` | Answer the review of 1 December 2026; record the 2 December parity runs |
| 2026-12-03 | `65bd605329` | `076eb17522` | Add the final benchmark session of 2-3 December (Java, TS parity, TS main) |

Full IDs (old, then new):

```
e5fd3ba6b4caee302a90daa8600a58b421c361bb 9fa5d33c2e08da29469b51801c1b54fe97705dbd
a5b0a62ff8ac3f363dd98693729b6636f9dc5106 8872a64ad627b834cf8ec38195b4fbe1e71846bf
cc7fcba6c0f7b741f1bc4c3a5c2d66f5731136cb c8c81441af8dd8302d07a18ee0ff746f2584d948
61f287f1a1f3945cf34e87528f6d55c268e0560c 9b7dabfc7747c1191150cdb190dd8f1dfec8d532
23883c634ab3e3308eaaa238a6492df45e63bdaf bd321a01c6be93aa5e85da1a9fcc77cd474a30ab
2a299d7f822b6135eb322c6334b38a59121f1be3 1ddfdb356a3330d8f45b897c3a71a9f8d2d0aab9
4a72cdfe6ed13229494af43c430b4ea40c73bdc7 ad0d5ce53f8390b1df92f46672ec58b36510ead1
1a67ac5564e266e8adf8a343547c5133047b3796 95a60517449f1b46f46f1fe667ee9671a53b6ef5
2c2e581a1a8db929a66e47d4d97b0593b5f0d343 c8365b22632c46306a8b863a7b628ac308e25761
8a4e82107a3b0ea16918835c874214c780859b97 b021a237bacee0093fb5d2f3e70331fb2a14b21c
2fe7777b73ce1504712504f9067998005db9fe5c 64b3f2971b911bed93181cb1bcf0d58b62fbad73
49996a283cfaf49ffa1ef2cf53c604df93697a42 818d45ac84da5cd56a2a44b548a49e6020e3a05f
6f3ac2552f3dd2c0df04707da8d9983f63c3f1bf c4722d0fc4698624ba68ba5b951e0e4ab56bc7b9
a96bc6378b719955b256d7bb94f54ac2a6d2523d e53517c09687f7d0993d9adb66cf4fd913036906
ad43e92c25acf5b380e5a6f7f336cc0d7c46c6b9 abb7a150f106e973f1f201fd9c5987159aa3fc79
5f4b5d6bb2a7199df23120960699b4848322d9fc d3e88beb041064a4b712c97bbeb33823fe9508fa
a78a5dec2b9756528170226a4f1dc2af21bae4cb b5bb015fb68bdf1491af282f38bd08888106036c
8d3c8ce70fe7d5d9a63edeeddbc92dad717aa0c5 8f766065d2902ae5182365f3c9c2cb4186f84f05
c7f6d0ea41a9bce8b6669d3ca27b75feb8b03912 b1b60221347d2190f3935efd4895f8500566a2a8
4cd91cc32d6875a31bc513f7fd6735ee8a0a9601 b0d8fa75ac3a9dffd57669e7eed31e4c74525ffb
60e91e44b03187337efc54ff91f2623fce51153a 2c64ea60ad15995c46c822dc0b8ad88fb6f423c7
a2abb1f08e21c18b89782b745b718a9cc1cfe7d5 625b54ea8f39780f9e42dc7bec7cc02e652a61e6
65bd6053297844c32069f625b926d6ac8c5c676c 076eb175227ace2b6d28911e1dfb69cb55ad4e75
```
