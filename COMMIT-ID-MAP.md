# Commit ID map: history rewrites of 10 and 29 December 2026

This repository's history was rewritten on 10 December 2026 and again on 29 December 2026, before the move to HMCTS GitHub. Every commit ID changed each time. The first table maps the IDs cited before 10 December to the current IDs. The second maps the IDs used from 10 to 29 December to the current IDs.

## Before 10 December 2026

| Date | Old ID | New ID | Subject |
|---|---|---|---|
| 2026-10-19 | `e5fd3ba6b4` | `e0c5832306` | TypeScript port of service-cp-caseadmin-case-urn-mapper with Java comparison |
| 2026-10-20 | `a5b0a62ff8` | `043cc5f78d` | Order cache writes and validate the backend reply as Jackson does |
| 2026-11-30 | `cc7fcba6c0` | `d4620ee053` | Update undici and fastify to patched releases; audit production dependencies in CI |
| 2026-11-30 | `61f287f1a1` | `b91966d032` | Add a backend-reply parity script for Java and TS |
| 2026-11-30 | `23883c634a` | `c31480e1c9` | Read createdAt exactly as Jackson's InstantDeserializer does |
| 2026-11-30 | `2a299d7f82` | `67f90ca0ba` | Describe the nullable fields in the OpenAPI spec and check every status |
| 2026-11-30 | `4a72cdfe6e` | `a92dc7e169` | Log startup failures as FATAL: install process handlers before loading config |
| 2026-11-30 | `1a67ac5564` | `909ae20640` | Follow backend redirects only within the backend's origin |
| 2026-11-30 | `2c2e581a1a` | `3cad8861d0` | Return a status text, not internal error detail, for server and backend errors |
| 2026-11-30 | `8a4e82107a` | `46841bd7fe` | Bound the mapping cache: expire entries and cap its size |
| 2026-11-30 | `2fe7777b73` | `c90658ec92` | Record Java/TS parity runs for main and ms05-review |
| 2026-11-30 | `49996a283c` | `4e9126d527` | Document the MS05 review response and update the README for ms05-review |
| 2026-11-30 | `6f3ac2552f` | `6f77bafa2a` | Remove a stray Vitest report from the previous commit; ignore .vitest |
| 2026-11-30 | `a96bc6378b` | `82e7da936d` | Record the branch's CI runs, including the failed format check |
| 2026-11-30 | `ad43e92c25` | `4fc8a85196` | Pin, repeat and load-check the benchmark for the Linux run |
| 2026-12-01 | `5f4b5d6bb2` | `4584e45aad` | Benchmark Java, TS main and TS ms05-review on Linux (30 Nov 2026) |
| 2026-12-01 | `a78a5dec2b` | `644dfaed69` | Describe the new branch layout: main has the code review applied, parity is like-for-like |
| 2026-12-02 | `8d3c8ce70f` | `8c057ff4ef` | Keep cache ordering across LRU eviction while lookups are in flight |
| 2026-12-02 | `c7f6d0ea41` | `73fa898db6` | Update cross-spawn to 7.1.2 and audit dev dependencies in CI |
| 2026-12-02 | `4cd91cc32d` | `52b814d8b3` | Reject negative year zero and check the resolved instant's range |
| 2026-12-02 | `60e91e44b0` | `65b72e52dc` | Compare createdAt reading directly with the Java service's Jackson |
| 2026-12-02 | `a2abb1f08e` | `40219a234f` | Answer the review of 1 December 2026; record the 2 December parity runs |
| 2026-12-03 | `65bd605329` | `444905cb86` | Add the final benchmark session of 2-3 December (Java, TS parity, TS main) |

Full IDs (old, then new):

```
e5fd3ba6b4caee302a90daa8600a58b421c361bb b82dc6e714f75590e49b0548fa3188ea1e0b213a
a5b0a62ff8ac3f363dd98693729b6636f9dc5106 614a9aefa0dc6cda8bc1de4860df0df700d20a6e
cc7fcba6c0f7b741f1bc4c3a5c2d66f5731136cb 2c4618662370ce7fa38ec8d2f918af2f585be0a2
61f287f1a1f3945cf34e87528f6d55c268e0560c f464d515f31aa821559f42b7674db44e70d40e7c
23883c634ab3e3308eaaa238a6492df45e63bdaf 633f3dcd0a1fee1bf8f9ab083261bea15d7eaa33
2a299d7f822b6135eb322c6334b38a59121f1be3 3d4663b61f05fdfd8cf1e92ffc8b25e592d46831
4a72cdfe6ed13229494af43c430b4ea40c73bdc7 a843326dd4f927b69f21c59566297bbe45030ef3
1a67ac5564e266e8adf8a343547c5133047b3796 320fe2c496af14a0a0d3c00cde4949c21b1362ba
2c2e581a1a8db929a66e47d4d97b0593b5f0d343 82a81c9d8e210e63300cb891c290f24176def12c
8a4e82107a3b0ea16918835c874214c780859b97 4b90baeb63c13347168ae751f4c8196463a36c7d
2fe7777b73ce1504712504f9067998005db9fe5c f48c28c2fd89e3acf847ce5496714784c406f2c9
49996a283cfaf49ffa1ef2cf53c604df93697a42 91b0cf8570154f8577099d750002098ae6210b11
6f3ac2552f3dd2c0df04707da8d9983f63c3f1bf 8e2774a910597a76a9a52d5bb8428a9a7ae1c628
a96bc6378b719955b256d7bb94f54ac2a6d2523d f291c7c63fbc6788142cb3bdd9cea2677340f143
ad43e92c25acf5b380e5a6f7f336cc0d7c46c6b9 22a4e4bc336bbb05a2903d6feb9e6538bfec537e
5f4b5d6bb2a7199df23120960699b4848322d9fc b58bd8acf960c4eeacc47ad832f80c9c8cb57f46
a78a5dec2b9756528170226a4f1dc2af21bae4cb 477fe0d8a337e6e52b0c4c912aa0215cf98d8d3f
8d3c8ce70fe7d5d9a63edeeddbc92dad717aa0c5 ee9f076cc4b102b2aad2e5bbaf0e72f59a628f2c
c7f6d0ea41a9bce8b6669d3ca27b75feb8b03912 5c7711e2abde66371adcafdf3b1654710fc25d66
4cd91cc32d6875a31bc513f7fd6735ee8a0a9601 86ee65a4d3e043d44fbb4e64ceebe8fd45bbfcab
60e91e44b03187337efc54ff91f2623fce51153a b35fecff639be0a7bc71a0af6609b7a1fd06c74c
a2abb1f08e21c18b89782b745b718a9cc1cfe7d5 85f8daca00506c77b9f88e2fe27ed3b5c32e052c
65bd6053297844c32069f625b926d6ac8c5c676c 4ca379a4022dedf271fe87820aed69cb35d22c39
```

## 10 to 29 December 2026

| Date | Old ID | New ID | Subject |
|---|---|---|---|
| 2026-10-19 | `9fa5d33c2e` | `e0c5832306` | TypeScript port of service-cp-caseadmin-case-urn-mapper with Java comparison |
| 2026-10-20 | `8872a64ad6` | `043cc5f78d` | Order cache writes and validate the backend reply as Jackson does |
| 2026-11-30 | `1ddfdb356a` | `67f90ca0ba` | Describe the nullable fields in the OpenAPI spec and check every status |
| 2026-11-30 | `64b3f2971b` | `c90658ec92` | Record Java/TS parity runs for main and ms05-review |
| 2026-11-30 | `818d45ac84` | `4e9126d527` | Document the MS05 review response and update the README for ms05-review |
| 2026-11-30 | `95a6051744` | `909ae20640` | Follow backend redirects only within the backend's origin |
| 2026-11-30 | `9b7dabfc77` | `b91966d032` | Add a backend-reply parity script for Java and TS |
| 2026-11-30 | `abb7a150f1` | `4fc8a85196` | Pin, repeat and load-check the benchmark for the Linux run |
| 2026-11-30 | `ad0d5ce53f` | `a92dc7e169` | Log startup failures as FATAL: install process handlers before loading config |
| 2026-11-30 | `b021a237ba` | `46841bd7fe` | Bound the mapping cache: expire entries and cap its size |
| 2026-11-30 | `bd321a01c6` | `c31480e1c9` | Read createdAt exactly as Jackson's InstantDeserializer does |
| 2026-11-30 | `c4722d0fc4` | `6f77bafa2a` | Remove a stray Vitest report from the previous commit; ignore .vitest |
| 2026-11-30 | `c8365b2263` | `3cad8861d0` | Return a status text, not internal error detail, for server and backend errors |
| 2026-11-30 | `c8c81441af` | `d4620ee053` | Update undici and fastify to patched releases; audit production dependencies in CI |
| 2026-11-30 | `e53517c096` | `82e7da936d` | Record the branch's CI runs, including the failed format check |
| 2026-12-01 | `b5bb015fb6` | `644dfaed69` | Describe the new branch layout: main has the code review applied, parity is like-for-like |
| 2026-12-01 | `d3e88beb04` | `4584e45aad` | Benchmark Java, TS main and TS ms05-review on Linux (30 Nov 2026) |
| 2026-12-02 | `2c64ea60ad` | `65b72e52dc` | Compare createdAt reading directly with the Java service's Jackson |
| 2026-12-02 | `625b54ea8f` | `40219a234f` | Answer the review of 1 December 2026; record the 2 December parity runs |
| 2026-12-02 | `8f766065d2` | `8c057ff4ef` | Keep cache ordering across LRU eviction while lookups are in flight |
| 2026-12-02 | `b0d8fa75ac` | `52b814d8b3` | Reject negative year zero and check the resolved instant's range |
| 2026-12-02 | `b1b6022134` | `73fa898db6` | Update cross-spawn to 7.1.2 and audit dev dependencies in CI |
| 2026-12-03 | `076eb17522` | `444905cb86` | Add the final benchmark session of 2-3 December (Java, TS parity, TS main) |
| 2026-12-10 | `7dc69d5732` | `1558fe0b11` | Docs: update commit references after the history rewrite of 10 December 2026 |
| 2026-12-15 | `b47241c1d8` | `c1a12c5f1a` | Add a map of commit IDs before and after the history rewrite of 10 December 2026 |
