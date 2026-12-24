# Coverage

Written by `pipeline/coverage.py` from `switchboard/catalogue/snapshot.json`. Do not edit by hand.

Snapshot of 2026-12-24: 57 models from 15 makers. 56 have at least one score. 857 scores in 22 tests, counting every effort setting. 57 models have a price, and 35 of those prices were confirmed on the maker's own page.

## Tasks

| Task | Evidence | Tests, main one first | Models measured in the main test | Why |
|---|---|---|---|---|
| Writing and editing | Direct test | Arena, writing and language; Arena, creative writing | 44 | People judged answers to real writing requests. That shows taste, not whether the facts are right. |
| Learning and explaining | Related test | GPQA Diamond; SimpleQA Verified; Arena, all requests | 43 | Expert science questions show knowledge and reasoning. They do not show how clearly a model explains. |
| Maths | Direct test | FrontierMath, tiers 1 to 3; OTIS Mock AIME 2024 to 2025; FrontierMath, tier 4 | 45 | These tests are maths problems with checked answers. |
| Coding | Direct test | LiveBench 2.0, coding; Arena, web development; MirrorCode | 33 | The test asks for fixes to real software. Short scripts and explanations of code were not measured. |
| Research and facts | Related test | SimpleQA Verified; LiveBench 2.0, research; Arena, web search | 42 | The test asks for facts from memory. An app that searches the web can do better than this score suggests. |
| Data analysis | Related test | LiveBench 2.0, data analysis | 33 | Short questions on small tables. Charts, statistics and large files were not measured. |
| Reading documents and PDFs | Direct test | Arena, documents | 20 | People judged answers about documents. Nobody checked the answers against the document. |
| Making slides and documents | Direct test | LiveBench 2.0, design | 33 | The test asks for finished slide decks, PDFs and Word documents. It checks how they look, not whether the content is right. |
| Understanding images | Direct test | Arena, images; Arena, text in images; Arena, diagrams; Furniture Assembly | 37 | People judged answers about images. That shows preference, not whether every detail is right. |
| Summarising and extracting | Related test | Vectara hallucination leaderboard; Arena, long requests | 8 | The test checks that a summary adds nothing. It does not check whether the main points are there. |
| Translation | No fitting test | none | 0 | The best test found, WMT26, had people judge earlier models. Only one of them is still in this list. |

## Tests

| Test | Version | Size | Measured | Limits |
|---|---|---|---|---|
| [LiveBench 2.0, coding](https://livebench.ai/) | 16 December 2026 | 22 tasks, one run each | 33 | Few tasks, so scores are uncertain. A task that could not be run counts as 0. The model works alone with tools, which differs from a chat. |
| [MirrorCode](https://epoch.ai/benchmarks/mirrorcode) | Medium and large programs, two languages | 30 tasks, up to three runs each | 30 | Few tasks, so scores are uncertain. Long autonomous work, not small fixes or chat about code. |
| [Arena, web development](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | 23 December 2026 | votes by visitors | 50 | Votes show what people preferred. Nobody checked the code. |
| [FrontierMath, tiers 1 to 3](https://epoch.ai/benchmarks/frontiermath-tiers-1-3-v2) | v2, June 2026 | about 285 private problems | 45 | Far harder than school or university exercises. OpenAI paid for the benchmark and can see part of it. |
| [FrontierMath, tier 4](https://epoch.ai/benchmarks/frontiermath-tier-4-v2) | v2, June 2026 | about 41 private problems | 44 | Few problems, so scores are uncertain. OpenAI paid for the benchmark and can see part of it. |
| [OTIS Mock AIME 2024 to 2025](https://epoch.ai/benchmarks/otis-mock-aime-2024-2025) | 2024 and 2025 papers | 45 problems | 48 | Only 45 problems, and the best models solve nearly all of them. The problems are public. |
| [GPQA Diamond](https://epoch.ai/benchmarks/gpqa-diamond) | Diamond set | 198 questions | 43 | It tests knowledge and reasoning in science. It does not test how well a model teaches. Guessing gives 25%. |
| [SimpleQA Verified](https://epoch.ai/benchmarks/simple-qa-verified) | Verified set | 1,000 questions | 42 | No web search was allowed. An app that searches the web can do much better than this score suggests. |
| [LiveBench 2.0, research](https://livebench.ai/) | 16 December 2026 | 22 briefs, one run each | 33 | Few briefs, so scores are uncertain. A brief that could not be run counts as 0. Reports are marked automatically against a list of points. |
| [Arena, web search](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | 19 November 2026 | votes by visitors | 12 | Few of the current models, and a month older than the other votes. Nobody checked the answers. |
| [LiveBench 2.0, data analysis](https://livebench.ai/) | 16 December 2026 | 150 questions, one run each | 33 | Small tables and no tools. Charts, statistics and large files were not measured. |
| [LiveBench 2.0, design](https://livebench.ai/) | 16 December 2026 | 25 tasks, one run each | 33 | Few tasks, so scores are uncertain. A task that could not be run counts as 0. Checks look at layout and structure, not at whether the content is right. |
| [Arena, writing and language](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | 23 December 2026 | votes by visitors | 44 | Votes show what people preferred, not what is correct. The rating allows for length and formatting. |
| [Arena, creative writing](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | 23 December 2026 | votes by visitors | 44 | Votes show what people preferred, not what is correct. The rating allows for length and formatting. |
| [Arena, all requests](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | 23 December 2026 | votes by visitors | 44 | Votes show what people preferred, not what is correct. The rating allows for length and formatting. |
| [Arena, long requests](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | 23 December 2026 | votes by visitors | 44 | Many long requests hold a text to work on, but not all ask for a summary. Votes show what people preferred, not what is correct. |
| [Vectara hallucination leaderboard](https://github.com/vectara/hallucination-leaderboard) | 30 November 2026 | more than 7,700 texts | 8 | Vectara's own model is the judge, and it makes mistakes. Whether the main points are there was not measured. Models that refused more than 5 of 100 texts are left out. |
| [Arena, documents](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | 23 December 2026 | votes by visitors | 20 | Votes show what people preferred. Nobody checked the answers against the document. |
| [Arena, images](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | 23 December 2026 | votes by visitors | 37 | Votes show what people preferred, not what is correct. The rating allows for length and formatting. |
| [Arena, text in images](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | 23 December 2026 | votes by visitors | 37 | Votes show what people preferred, not what is correct. The rating allows for length and formatting. |
| [Arena, diagrams](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | 23 December 2026 | votes by visitors | 36 | Votes show what people preferred, not what is correct. The rating allows for length and formatting. |
| [Furniture Assembly](https://epoch.ai/benchmarks/furniture-assembly) | September 2026 | 60 photos | 37 | A narrow test of looking at pictures. It says little about reading text, tables or charts. |

## Models

At the highest effort that was measured: a score out of 100, or for tests whose name begins with "Votes" a rating. 100 points more in a rating mean about 64 of 100 votes. A blank means not measured. It does not mean low.

| Model | Fixing real bugs | Long coding jobs | Votes on web pages and apps | Research-level maths | Hardest maths | Competition maths | Expert science questions | Facts from memory | Research reports | Votes on answers with web search | Questions on small tables | Slides and documents | Votes on writing | Votes on stories and poems | Votes on everyday requests | Votes on long requests | Summaries that add nothing | Votes on answers about documents | Votes on answers about images | Votes on reading text in images | Votes on charts and diagrams | Photos against a manual |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| GPT-6.3 Astra | 88.6 |  | 1938 | 94.4 | 100.0 | 100.0 | 96.5 | 76.4 | 86.8 |  | 82.9 | 84.8 | 1533 | 1547 | 1552 | 1550 |  | 1562 | 1364 | 1387 | 1429 | 89.2 |
| GPT-6.2 Astra |  | 67.8 | 1779 | 92.6 | 100.0 | 100.0 | 96.8 | 78.5 |  | 1249 |  |  | 1456 | 1453 | 1459 | 1471 |  | 1454 | 1269 | 1280 | 1297 | 89.2 |
| GPT-6.2 Sol | 77.8 | 70.0 | 1756 | 92.6 | 95.1 | 100.0 | 96.2 | 70.8 | 90.1 | 1228 | 81.1 | 83.8 | 1454 | 1437 | 1465 | 1471 |  |  |  |  |  | 90.8 |
| GPT-6.1 Sol |  | 61.1 | 1750 | 93.7 | 100.0 | 100.0 | 95.4 | 73.9 |  | 1249 |  |  | 1463 | 1448 | 1482 | 1486 |  |  | 1290 | 1301 | 1327 | 80.0 |
| GPT-6.1 Terra | 77.7 | 76.7 | 1694 | 90.9 | 92.7 | 100.0 | 94.3 | 57.3 | 79.1 |  | 82.3 | 81.0 | 1460 | 1454 | 1474 | 1482 |  |  | 1272 | 1284 | 1301 | 79.2 |
| GPT-6 Luna | 58.1 | 26.7 | 1581 | 79.0 | 56.1 | 98.9 | 90.5 | 41.4 | 48.5 | 1208 | 73.4 | 76.1 | 1420 | 1406 | 1441 | 1447 |  |  | 1238 | 1249 | 1269 | 44.2 |
| GPT-6 Astra |  | 60.0 | 1766 | 93.7 | 97.6 | 100.0 | 95.8 | 75.6 |  | 1245 |  |  | 1467 | 1454 | 1478 | 1490 | 91.3 | 1475 | 1285 | 1300 | 1317 | 80.0 |
| GPT-6 Sol |  | 48.9 | 1674 | 89.8 | 90.0 | 100.0 | 94.3 | 60.7 |  | 1229 |  |  | 1441 | 1428 | 1460 | 1466 | 93.5 |  | 1257 | 1276 | 1293 | 58.3 |
| GPT-5.6 Sol |  | 55.6 |  | 89.1 | 82.9 | 100.0 | 93.5 | 69.7 |  | 1254 |  |  | 1483 | 1471 | 1485 | 1497 | 87.6 | 1484 | 1288 | 1298 | 1319 | 56.7 |
| GPT-5.6 Terra |  | 41.1 |  | 86.0 | 70.7 | 99.7 | 93.3 | 43.2 |  |  |  |  | 1448 | 1431 | 1468 | 1469 |  | 1474 | 1268 | 1279 | 1297 | 54.2 |
| GPT-5.6 Luna |  | 21.1 |  | 82.1 | 61.0 | 98.3 | 91.6 | 41.0 |  |  |  |  | 1433 | 1411 | 1453 | 1452 |  | 1461 | 1256 | 1266 | 1280 | 42.5 |
| Claude Fable 5.2 | 79.2 | 98.9 | 1815 | 95.1 | 100.0 | 99.7 | 93.9 | 94.0 | 94.5 |  | 81.5 | 86.5 | 1519 | 1527 | 1505 | 1518 |  | 1474 | 1299 | 1315 | 1328 | 90.0 |
| Claude Opus 5.6 | 88.5 |  | 1853 |  |  | 100.0 |  | 89.1 | 93.4 |  | 84.9 | 83.8 |  |  |  |  |  |  |  |  |  | 94.2 |
| Claude Sonnet 5.6 | 88.1 |  |  |  |  | 100.0 |  | 72.4 | 86.3 |  | 75.7 | 84.9 |  |  |  |  |  |  |  |  |  | 87.5 |
| Claude Haiku 5.5 | 68.8 | 78.9 | 1595 | 75.1 | 46.3 | 98.9 | 89.6 | 23.8 | 84.3 |  | 53.1 | 79.7 | 1392 | 1363 | 1424 | 1422 |  |  |  |  |  | 47.5 |
| Claude Opus 5.5 | 79.3 | 95.6 | 1820 | 91.2 | 95.0 | 100.0 | 90.6 | 72.2 | 88.9 | 1213 | 80.3 | 84.5 | 1517 | 1515 | 1503 | 1520 | 90.1 |  | 1292 | 1310 | 1335 | 83.3 |
| Claude Sonnet 5.5 | 68.7 | 97.8 | 1771 | 88.8 | 80.5 | 100.0 | 95.6 | 46.5 | 88.0 |  | 59.5 | 81.3 | 1466 | 1461 | 1473 | 1488 |  |  | 1263 | 1282 | 1293 | 75.0 |
| Claude Fable 5.1 |  | 93.3 | 1742 | 90.2 | 87.8 | 100.0 |  | 70.8 |  | 1227 |  |  | 1498 | 1492 | 1501 | 1510 |  | 1498 | 1290 | 1306 | 1324 | 70.0 |
| Claude Opus 5 |  | 87.8 | 1692 | 85.6 | 73.2 | 98.9 | 93.9 | 59.9 |  | 1213 |  |  | 1480 | 1473 | 1488 | 1500 |  | 1488 | 1286 | 1301 | 1327 | 60.8 |
| Gemini 4 Carbon | 83.3 |  | 1758 | 90.5 | 95.1 | 100.0 | 96.5 | 77.7 | 92.5 |  | 86.5 | 80.8 | 1540 | 1545 | 1528 | 1552 |  |  |  |  |  | 77.5 |
| Gemini 4 Neon | 79.0 | 61.1 | 1762 | 91.2 | 97.6 | 100.0 | 96.3 | 75.2 | 94.5 |  | 85.3 | 81.7 | 1522 | 1519 | 1517 | 1534 |  |  |  |  |  | 89.2 |
| Gemini 4 Hydrogen | 68.6 | 58.9 | 1697 | 88.1 | 87.8 | 100.0 | 96.8 | 70.9 | 86.8 |  | 83.2 | 77.8 | 1502 | 1502 | 1495 | 1514 |  |  |  |  |  | 57.5 |
| Gemini Helium | 73.8 |  | 1756 | 88.8 | 87.8 | 100.0 | 93.6 | 72.7 | 91.4 |  | 81.9 | 76.0 | 1504 | 1504 | 1497 | 1510 |  |  |  |  |  | 76.7 |
| Gemini 3.8 Flash |  | 38.9 | 1585 | 68.4 | 21.9 | 98.9 | 95.4 | 69.7 |  |  |  |  | 1496 | 1492 | 1498 | 1513 |  | 1469 | 1293 | 1314 | 1336 | 31.7 |
| Gemini 3.6 Flash |  | 23.3 | 1538 | 59.0 | 21.9 | 94.2 | 94.1 | 66.2 |  |  |  |  | 1474 | 1471 | 1483 | 1485 |  | 1453 | 1280 | 1299 | 1312 | 23.3 |
| Gemini 3.5 Flash Lite |  |  | 1435 | 26.0 | 0.0 | 71.1 | 83.3 |  |  |  |  |  | 1444 | 1437 | 1455 | 1463 |  |  | 1267 | 1281 | 1288 |  |
| DeepSeek V4.1 Flash | 67.3 |  | 1701 |  |  |  |  |  | 82.4 |  | 79.4 | 77.3 |  |  |  |  |  |  | 1279 | 1308 |  |  |
| DeepSeek V4 Pro |  | 33.3 | 1582 | 64.6 | 26.8 | 98.6 | 91.7 | 52.9 |  |  |  |  | 1454 | 1445 | 1464 | 1475 |  |  |  |  |  |  |
| Qwen4 Max | 47.1 | 47.8 | 1736 | 78.6 | 53.7 | 100.0 | 94.0 | 54.1 | 84.7 |  | 83.4 | 79.4 |  |  |  |  |  |  |  |  |  | 34.2 |
| Qwen4 35B-A3B | 53.1 |  | 1564 | 49.5 | 14.6 | 96.7 | 88.0 | 12.9 | 77.5 |  | 74.2 | 73.2 |  |  |  |  |  |  |  |  |  | 29.2 |
| Qwen3.8 Max |  | 52.2 | 1671 | 74.7 | 46.3 | 99.4 | 92.7 | 45.8 |  | 1226 |  |  | 1478 | 1473 | 1485 | 1499 |  |  | 1294 | 1312 | 1322 |  |
| Qwen3.8 Flash |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | 86.7 |  |  |  |  |  |
| Qwen3.7 Flash |  |  |  | 19.3 |  | 86.7 | 82.3 |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Grok 4.7 | 50.3 | 54.4 | 1641 | 53.0 | 17.1 | 98.1 | 92.7 | 56.0 | 89.5 |  | 76.9 | 75.4 | 1430 | 1420 | 1442 | 1453 |  |  | 1249 | 1264 | 1287 | 20.8 |
| Grok 4.6 |  | 41.1 | 1619 | 66.0 | 31.7 | 99.2 | 93.2 | 48.9 |  |  |  |  | 1450 | 1443 | 1456 | 1475 |  | 1451 | 1264 | 1276 | 1296 | 40.0 |
| Grok 4.5 |  | 32.2 | 1553 | 57.2 | 24.4 | 97.8 | 93.4 | 48.3 |  | 1206 |  |  | 1458 | 1450 | 1466 | 1480 |  | 1466 | 1280 | 1290 | 1308 | 22.5 |
| Mistral Large 4 | 56.0 | 40.0 | 1572 | 58.6 | 26.8 | 98.3 | 88.1 | 20.0 | 80.3 |  | 76.6 | 80.1 | 1384 | 1365 | 1424 | 1427 |  |  | 1232 | 1250 | 1271 | 20.8 |
| Mistral 5 Flash | 66.3 |  | 1657 | 82.1 | 56.1 | 100.0 | 93.6 | 29.6 | 76.5 |  | 81.6 | 78.9 | 1410 | 1389 | 1442 | 1432 |  | 1429 | 1245 | 1259 | 1267 |  |
| Mistral 5 Nano | 61.5 |  | 1607 | 77.5 | 46.3 | 100.0 | 91.4 | 14.7 | 68.4 |  | 78.6 | 76.4 | 1378 | 1360 | 1421 | 1412 |  | 1421 | 1221 | 1244 | 1246 |  |
| Mistral Small 4 |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Kimi K3.1 Pro | 51.0 | 43.3 | 1682 | 78.2 | 65.8 | 100.0 | 94.2 | 62.2 | 82.1 |  | 79.1 | 76.3 | 1473 | 1456 | 1481 | 1488 |  |  |  |  |  | 55.8 |
| Kimi K3 |  |  | 1659 | 72.2 | 39.0 | 97.2 | 93.1 | 50.6 |  |  |  |  | 1478 | 1465 | 1488 | 1502 |  | 1475 | 1282 | 1303 | 1327 | 34.2 |
| GLM-5.4 | 60.4 |  | 1692 | 67.4 | 41.5 | 97.2 | 90.5 | 37.0 | 86.0 |  | 72.2 | 75.8 |  |  |  |  |  |  | 1272 | 1282 | 1330 | 23.3 |
| GLM-5.3 |  |  | 1620 | 68.8 | 29.3 | 91.1 | 90.9 | 41.0 |  |  |  |  | 1465 | 1453 | 1482 | 1489 |  |  |  |  |  |  |
| GLM-5.3-Flash | 63.4 |  | 1612 | 55.8 | 17.1 | 93.9 | 90.1 |  | 73.9 |  | 76.4 | 73.7 | 1452 | 1437 | 1475 | 1479 | 91.5 |  | 1275 | 1290 | 1311 |  |
| MiniMax-M4 | 60.2 |  | 1732 |  |  |  |  |  | 86.8 |  | 78.8 | 78.0 | 1443 | 1422 | 1456 | 1472 |  |  | 1252 | 1264 | 1283 |  |
| MiniMax-M3.1-Flash | 53.7 |  | 1582 |  |  |  |  |  | 76.7 |  | 71.4 | 71.6 |  |  |  |  | 89.0 |  |  |  |  |  |
| MiniMax-M3 |  |  | 1484 |  |  | 71.1 | 90.9 |  |  |  |  |  | 1404 | 1383 | 1432 | 1440 | 88.8 | 1435 | 1231 | 1244 | 1260 |  |
| Muse Wonder | 56.9 | 45.6 | 1644 | 82.1 | 70.7 | 99.4 |  |  | 93.0 |  | 81.6 | 71.3 | 1498 | 1487 | 1513 | 1512 |  |  | 1308 | 1321 | 1343 | 54.2 |
| Muse Spark 1.3 | 64.0 | 54.4 | 1651 | 74.0 | 46.3 | 99.2 |  |  | 82.5 |  | 79.6 | 75.6 | 1479 | 1472 | 1498 | 1498 |  | 1472 | 1290 | 1308 | 1329 |  |
| Muse Ember 1.1 | 56.8 |  | 1652 | 80.0 | 65.8 | 99.7 | 92.3 | 29.6 | 90.9 |  | 80.0 | 70.7 |  |  |  |  |  |  |  |  |  | 52.5 |
| MiMo-V2.6-Pro | 42.0 |  | 1625 |  |  |  |  |  | 84.8 |  | 72.3 | 73.5 | 1456 | 1450 | 1480 | 1496 |  |  | 1248 | 1260 | 1276 |  |
| MiMo-V2.6-Flash |  |  | 1636 |  |  |  |  |  |  |  |  |  | 1412 | 1390 | 1450 | 1456 |  |  | 1244 | 1259 | 1267 |  |
| Ergo 1.0 (Global) | 65.6 |  | 1614 | 69.8 | 51.2 | 97.2 | 91.5 | 39.3 | 81.7 |  | 79.1 | 72.9 |  |  |  |  |  |  |  |  |  |  |
| Inkling 2 Mini | 46.4 |  | 1559 | 41.0 | 9.8 | 92.5 | 86.9 | 8.6 | 71.8 |  | 71.6 | 73.8 | 1300 | 1246 | 1369 | 1361 |  | 1392 | 1171 | 1194 | 1214 | 17.5 |
| Inkling 2 Small | 69.8 |  | 1639 |  |  |  |  |  | 88.5 |  | 78.2 | 65.9 | 1380 | 1341 | 1410 | 1406 |  | 1421 | 1222 | 1244 | 1261 |  |
| Hy4 |  |  | 1652 |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
