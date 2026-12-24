# Labelling requests by hand

The figures on reading a request rest on labels made by an AI. If a person labels some of the same requests, we can see how far the two agree and judge the reader by the person's labels instead. Use only this page. Do not look at the AI's labels or at what the Advisor finds.

`python pipeline/intent/train.py kit` writes `data/private/v2/intent-2/label-kit.csv` with 150 requests. These are messages of real people, so keep the file private.

Write one or more codes for each request in the column `codes`, without spaces, or `-` if nothing fits. Name what the person wants, not every topic in the text. When in doubt, use one code.

| Code | Kind of task | Examples |
|---|---|---|
| w | Writing and editing | stories, emails, corrections, names, ideas for something creative |
| l | Learning and explaining | what something means, how it works, homework and quiz questions |
| m | Maths | anything that has to be calculated or proved |
| c | Coding | programs, errors, databases, servers, commands |
| r | Research and facts | people, products, places, lists of real things, news |
| d | Data analysis | spreadsheets, tables, statistics on data |
| p | Reading documents | questions about a PDF or a long document |
| x | Making slides and documents | slide decks, formatted files |
| v | Understanding images | questions about a picture |
| s | Summarising and extracting | making a given text or book shorter, pulling facts out of it |
| t | Translation | from one language to another |
| - | None of these | small talk, making images, role play, how to use a device, text without a request |

Then run `python pipeline/intent/train.py agree`. It writes `reports/v2/intent-2/agreement.json`: the share of equal labels, Cohen's kappa for each kind, and the reader's results by the person's labels.
