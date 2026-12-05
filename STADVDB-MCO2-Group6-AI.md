# AI Prompt Log

STADVDB MCO2, Group 6

## Entry 1

- **Date:** 2026-12-01
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Set up the Exercise 5 answer tab and adapt it to the dataset
- **Prompt:**

  > 1. Create me another tab in [group report link] that will contain my answers for the Exercise 5. Exercise 5 info is in the context of this project folder. Create me an organized format for our answers based on this in the google docs in that tab.
  > 2. https://duckdb.org/docs/2.0/guides/snippets/dutch_railway_datasets
  >
  >    this is the dataset we'll be using. is it the services only that we can do or are there any other tables here we can choose?
  >
  > 3. Adjust the Exercise 5 tab to use duckdb's dutch railway dataset services

- **What we used:** The AI-created Exercise 5 tab template, adapted to the services dataset. The AI also changed the question's wording from IMDB to the Dutch Railway dataset.
- **How we verified it:** The AI read the tab text and table formatting back; page layout not checked visually.

## Entry 2

- **Date:** 2026-12-01
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Study fragmentation for Exercise 5
- **Prompt:**

  > 1. Read only the Silberzchats file in the linked local folder and summarize me for me the concepts I need to remember and learn in distributed systems to help answer my Exercise 5
  > 2. Help me understand more of the fragmentation, how I can do it, so that I'll be able to easily answer A1 of the exercise 5
  > 3. we'll be using dutch railway dataset: services (https://duckdb.org/docs/2.0/guides/snippets/dutch_railway_datasets)
  > 4. can you give an example of both the fragmentation types for the services in duckdb's dutch railway dataset
  > 5. for the horizontal's one node serving NS reports, can I change the company for this node to what i like?

- **What we used:** Used as study material: concept summary and fragmentation examples.
- **How we verified it:** Verified against the source file as well as the services table.

## Entry 3

- **Date:** 2026-12-01 to 2026-12-02
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Set up the cloud containers, install MySQL, create accounts
- **Prompt:**

  > 1. if vm is shutdown or stopped, is reinstall required?
  > 2. i'm done installing. help me create sepaaraate non-root account
  > 3. is CHOOSE_A_STRONG_PASSWORD same for all VMs? also, how do i determine which is which for the % in the IP address?
  > 4. this output nothing and just showed the root...:
  > 5. done with createing user

- **What we used:** Setup commands and SQL from the AI to install MySQL and create a non-root daily user and a least-privilege app account.
- **How we verified it:** I ran the commands on the nodes and sent screenshots; later cross-node logins with the app account succeeded.

## Entry 4

- **Date:** 2026-12-01 to 2026-12-02
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Allow MySQL connections between the nodes
- **Prompt:**

  > 1. does this mean i have to login to the admin account? brief answer only
  > 2. done bind_address change, and testing. all directions connect

- **What we used:** AI steps to change bind-address and test the connections.
- **How we verified it:** I reported that all six node-to-node directions connect via manual runs.

## Entry 5

- **Date:** 2026-12-01 to 2026-12-02
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Schema script file help in loading to the nodes
- **Prompt:**

  > 1. how do i put the file into the nodes
  > 2. if i do the nano and load to nodes, will my teammates have to do it themselves or since this is a VM, it's good after my process?
  > 3. here is my draft schema script. challenge my thinking
  >
  >    ```mysql
  >    DROP TABLE IF EXISTS services;
  >
  >    CREATE TABLE services (
  >      stop_id INT AUTO_INCREMENT,
  >      service_date DATE NOT NULL,
  >      service_type VARCHAR(20) NOT NULL,
  >      station_code VARCHAR(10) NOT NULL,
  >      departure_delay INT UNSIGNED NOT NULL,
  >      PRIMARY KEY (stop_id)
  >    );
  >    ```
  >
  > 4. I made it into stadvdb_mco2 (database name)
  > 5. also,
  >
  >    ```mysql
  >    CREATE DATABASE IF NOT EXISTS stadvdb_mco2;
  >    USE stadvdb_mco2;
  >
  >    CREATE TABLE services (
  >      stop_id INT,
  >      service_date DATE NOT NULL,
  >      service_type VARCHAR(20) NOT NULL,
  >      station_code VARCHAR(10) NOT NULL,
  >      departure_delay INT UNSIGNED NOT NULL,
  >      PRIMARY KEY (stop_id)
  >    );
  >    ```
  >
  >    fixed also the database name as well as the grants
  >
  > 6. done. i haven't loaded the schema.sql into each node. how do i do this too?
  > 7. should i do this on terminal or on each node on ccs cloud?

- **What we used:** The AI reviewed the schema script and wrote the first scripts/README.md.
- **How we verified it:** The AI checked column sizes against the July data. The table was later compared on all three nodes (Check 1).

## Entry 6

- **Date:** 2026-12-02
- **Member:** John Lloyd Sunga
- **AI tool:** Claude (model not recorded)
- **Task:** Copy and run the schema on the nodes, fix grants
- **Prompt:**

  > 1. we are given ssh -p 20\*\*\* [username]@... command. where is that usable?
  > 2. difference of scp and ssh. brief answer only
  > 3. wait do i need to start all nodes?
  > 4. i started the nodes
  > 5. done running schema.sql to each
  > 6. how do i delete grants for mco2 db
  > 7. done fixing the grants, checking the services table, and checking the 0 count. what's next
  > 8. update for me the readme.md to reflect the process of loading the schema.sql
  > 9. quick question: scripts/README.md is just for instruction, but my teammates don't need to run them again for each of their own devices right?

- **What we used:** AI commands for copying and running the schema; AI update of scripts/README.md.
- **How we verified it:** I reported the table check and a row count of 0 on the nodes. No saved output for Check 1.

## Entry 7

- **Date:** 2026-12-02
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Write test queries for the node checks
- **Prompt:**

  > 1. help me create the sql scripts for these row count checks
  > 2. where and when do i run these check sql scripts?
  > 3. how do i scp what is the command and where do i run

- **What we used:** Test scripts: scripts/checks/check2 to check5 .sql.
- **How we verified it:** Manual run on the nodes: saved outputs for Checks 2 and 4; Check 3 and 5 files compared with 0 differences.

## Entry 8

- **Date:** 2026-12-04
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Find Member 1 gaps and unblocked tasks
- **Prompt:**

  > 1. evaluate all context of this project folder, then let me know what's missing and what's the next step.
  > 2. I'm member 1. Which of the missing rows above I can do without depending on members 2 to 4's tasks? which can I do that isn't blocked? can i do the tests?
  > 3. yes

- **What we used:** The gap list, used to pick the next tasks.
- **How we verified it:** The AI compared the repo and documents.

## Entry 9

- **Date:** 2026-12-04
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** AI log template
- **Prompt:**

  > 1. as for ai prompts logging, create in the repo a file with ai prompt log format with placeholders (basic, simple, no other unnecessary details)

- **What we used:** This file's template.
- **How we verified it:** Template committed.

## Entry 10

- **Date:** 2026-12-04
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Concurrency background for the report introduction and references
- **Prompt:**

  > 1. Summarize for me in one paragraph how concurrency is related to distributed database systems [uploaded: Bernstein and Goodman paper, PDF]
  > 2. https://www.geeksforgeeks.org/operating-systems/concurrency-control-in-distributed-transactions/
  > 3. how do i intext cite multiple sources for acm template
  > 4. narrow down to your specific use case -- what is your paper all about, why build a distributed database, how does your web application manage the access to the distributed database across the 3 nodes?
  >
  >    help me answer this. help me think by asking me questions instead

- **What we used:** The AI provided a summary of concurrency based on the file uploaded. The AI provided a brief answer on how to in-text cite multiple sources. The AI listed questions to help in thinking.
- **How we verified it:** The AI checked the web page and the existing citation style. I manually verified against the file and other provided resources.

## Entry 11

- **Date:** 2026-12-04 to 2026-12-05
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Report introduction: use case wording and proofreading
- **Prompt:**

  > 1. Hint for structure: aim for one or two sentences per part, and write each as "We [did what] because [reason]."
  >
  >    what do you mean by “ per part”?
  >
  > 2. Our web app stores real data about Dutch train services — each row representing a train type and its departure delay, station code and service date — from DuckDB’s dataset [ref/s]. Users are able to read and also add only the departure delay, and they are not allowed to edit or delete train type. The web app is testing concurrency, replication and recovery strategies in a distributed database system.
  > 3. a.
  > 4. Our web app stores real data about Dutch train services — one row js one train type with departure delays — from DuckDB’s dataset [ref/s]. Users are able to read and also insert a whole new row, and they are not allowed to edit or delete train type, service date, stop id, and station code of existing rows. They are also able to edit (update) a departure delay of a row. The web app is used to determine punctuality among train types.
  >
  >    We distributed the data across three nodes, as specified by the project specification, where node 1 contains all rows, node 2 contains Sprinter type trains, and node 3 contains all other types of trains. This was done via horizontal fragmentation since it is required by the project specs. This design allows us to test the punctuality of Sprinter, the train type with the most services.
  >
  > 5. [Pasted the same two paragraphs as in prompt 4]
  >
  >    #3 to be answered by my groupmate.
  >    proofread the answers I wrote and suggest improvements
  >
  > 6. Our web application stores real data about Dutch train services—one row is one train’s departure at one stop, with its type, station code and delay—extracted from the Dutch railway dataset in DuckDB’s documentation [2, 4]. Users of this web application are able to read rows and also insert new ones. They cannot edit the train type, service date, stop ID and station code of existing rows. They can, however, update a row’s departure delay. This will also be used to compare punctuality across train types.
  >    Our group distributed the data across three nodes, as specified by the project specification. Our Node 1 contains all rows, Node 2 contains Sprinter trains, and Node 3 contains all other types of trains. Nodes 2 and 3 hold horizontal fragments of the data via data replication. This design allows us to access data on the other fragmented nodes if node 1 goes down.. Additionally, our paper tests concurrency, replication and recovery strategies in this system.

- **What we used:** AI guiding questions, grammar edits and content corrections on John's drafts.
- **How we verified it:** I I checked claims against project notes and progress.

## Entry 12

- **Date:** 2026-12-04 to 2026-12-05
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Report Section 2 (Distributed Database Design): suggested corrections and improvements
- **Prompt:**

  > 1. help
  >
  >    Setup. Our distributed database consists of three nodes running MySQL, hosted on CCS Cloud. The data is a 21,000-row extract from July 2026 of the Dutch railway dataset [2, 4], where rows with cancelled departures and extreme delays of 1,380 minutes or more were excluded. Each row stores stop_id (as the primary key), service_date, service_type, station_code and departure_delay. Node 1 holds all 21,000 rows, Node 2 holds rows of Sprinter type that totals 9,300 rows, and Node 3 holds all other train types of 11,300 rows (Figure 1).
  >    Application. Our web application is used to check for train punctuality. Users can read rows and also insert new ones. They cannot edit the train type, service date, stop ID and station code of existing rows. They can, however, update a row’s departure delay.
  >    Design. The database is homogenous, because all nodes have the same MySQL DBMS and schema. In addition, our goal of testing punctuality requires that each node has the same schema and software, so that our comparisons are consistent and that, when we access data in Nodes 2 and 3 if Node 1 is down, data is also consistent. With that said, our distributed database is horizontally fragmented by service_type [5]. It is also replicated, since … We also chose this design as it is required by the project specification.

- **What we used:** The AI-provided suggestions to improve clarity via question-asking.
- **How we verified it:** I verified via progress check and group agreements.

## Entry 13

- **Date:** 2026-12-04 to 2026-12-05
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Fragmentation justification challenge
- **Prompt:**

  > 1. how do i reason about choosing horizontal fragmentation
  > 2. help improve my writing and challenge my reasoning: We used horizontal fragmentation, because, first, it was specified as a requirement in the project specification. Nodes 2 and 3 needed to have the same schema as Node 1 and were not allowed to have overlapping rows. As such, when combined, they should yield the full set of rows as Node 1. We split by service_type since, from our testing of options, this splitting is well-balanced, our team agreed for it to be uneditable, and it also answers our paper's goal about punctuality. The trade-off is if we want to compare Sprinter with Intercity using only Nodes 2 and 3, we need both nodes to do the comparison.
  > 3. help improve my writing and challenge my reasoning: Distributed databases are important because they allow each node to cooperate with one another in processing transactions, and can improve availability of data accessibility whenever a node fails unlike in a centralized database system [5]. In our project, the data is distributed across 3 nodes, with horizontal fragmentation where all rows are stored in Node 1, Sprinter rows are replicated in Node 2, and all other train types are replicated in Node 3. This is designed to allow a user to access data from, say, Node 2 when Node 1 is unavailable.

- **What we used:** AI analysis of the fragmentation choice, reasoning hints and grammar edits.
- **How we verified it:** I reread the specification, the resources provided, and applied as improvements and additional context.

## Entry 14

- **Date:** 2026-12-04 to 2026-12-05
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Limitations of the database design
- **Prompt:**

  > 1. If our distributed database system was of heterogeneous design, our system would use different schemas and software that would pose a major problem in query processing and transaction processing [5]. Each node would be limited in providing aid in transaction processing. Accordingly, fragmentation … In our web application, users are able to know which node a row is from. Users can look up help me improve and add placeholders i can fill
  > 2. If our distributed database system was of heterogeneous design, our system would use different schemas and software that would pose a major problem in query processing and transaction processing [5]. Each node would be limited in providing aid in transaction processing.
  >    Our horizontal fragmentation of Sprinter-versus-others split makse it harder to access Sprinter type when Node 1 is down. In our web application, users are able to know which node a row is from. Users can look up all columns.
  > 3. If our distributed database system were heterogeneous, it could use different schemas and software, which would complicate query processing and transaction processing [5]. Each node would be limited in how it cooperates in transaction processing.
  >    Our horizontal fragmentation of Sprinter-versus-others split makes it harder to access Sprinter type when Node 1 is down. In our web application, users are able to know which node a row is from. Users can look up all columns.
  > 4. Because our group used a homogeneous distributed database, every node must use the same schema and software. We also cannot mix in other columns.
  >    Our horizontal fragmentation of Sprinter-versus-others split makes it harder in doing comparisons when both fragments need both nodes. Users can look up by stop ID and see all five columns.
  > 5. Because our group used a homogeneous distributed database, every node must use the same schema and software. No node can have different columns.
  >    Our horizontal split between Sprinter and other train types makes comparisons more difficult, because comparing the two groups from the fragments requires both nodes. Users can only search by stop ID, too.

- **What we used:** AI corrections of claims and grammar.
- **How we verified it:** The AI checked the claims against the repo code (read, not run).

## Entry 15

- **Date:** 2026-12-04 to 2026-12-05
- **Member:** John Lloyd Sunga
- **AI tool:** Claude
- **Task:** Presentation slides in Canva improvement
- **Prompt:**

  > 1.  [Canva link]
  >
  > help me improve the format of our canva presentation slides as well as the flow
  >
  > 2. save

- **What we used:** The AI helped in formatting the presentation slides. It also helped in improving the flow of the slides.
- **How we verified it:** John approved each save. I proofread of the slide format and improvements.

## Entry 16

- **Date:** 2026-12-01 to 2026-12-03
- **Member:** Carl Martin Manalo
- **AI tool:** Codex
- **Task:** Scaffold the web app and build the first Records screen
- **Prompt:**

  > 1. i want to initialize and scaffold the react web app we will create for this project in the project's folder. separate the repo using the /frontend and /backend repo structure
  > 2. PLEASE IMPLEMENT THIS PLAN: [excerpt] **Build the Records screen first.** Your first deliverable is a React table where someone can find a train stop by ID and edit its departure delay using mock data.

- **What we used:** The React/Vite frontend and Express backend scaffold, the Vite API proxy, and the first Records screen for stop lookup and delay editing with sample data.
- **How we verified it:** Frontend lint and build passed for the scaffold, and a local request through Vite reached the Express health endpoint. The sample Records screen was added to the repository.

## Entry 17

- **Date:** 2026-12-04 to 2026-12-05
- **Member:** Carl Martin Manalo
- **AI tool:** Codex
- **Task:** Connect the frontend to the three node APIs
- **Prompt:**

  > 1. check my entire app's config to find the fix and connect to the nodes
  > 2. managed to connect to all three by keeping them running and switching between api proxy targets in the env. how do i test them further

- **What we used:** Guidance for configuring the Vite proxy to reach each node's Express API and checking which backend answered.
- **How we verified it:** I reported reaching all three node APIs by switching the proxy target while the backends were running. These checks covered API connectivity.

## Entry 18

- **Date:** 2026-12-05
- **Member:** Carl Martin Manalo
- **AI tool:** Codex
- **Task:** Build the cluster dashboard and complete record operations
- **Prompt:**

  > i want the ui to look something like this, with each node shown, and pages for transactions, replication, recovery, and test run.

- **What we used:** The dashboard with a three-node overview and pages for Transactions, Replication, Recovery, and Test Runs. The Transactions page uses the live API for stop lookup and row operations, including inserts.
- **How we verified it:** The dashboard pages and insert flow are present in the frontend source. The client requests were checked against the Express routes.

## Entry 19

- **Date:** 2026-12-05
- **Member:** Carl Martin Manalo
- **AI tool:** Codex
- **Task:** Run all concurrency and recovery cases from one script
- **Prompt:**

  > can we create a script that does all the tests in a file and outputs results

- **What we used:** The all-case mode in `backend/scripts/run-services-cases.mjs`, which runs C1–C3 and F1–F4 and writes per-trial results to JSONL for review in Test Runs.
- **How we verified it:** The saved local Node 1 and Node 2 run contains 21 entries covering all seven cases. Its recorded verdicts were 9 unverified and 12 failed.

## Entry 20

- **Date:** 2026-12-05
- **Member:** Carl Martin Manalo
- **AI tool:** Codex
- **Task:** Document how to run and share the local app
- **Prompt:**

  > create a guide for running the backend and frontend locally then tunneling with cloudflare

- **What we used:** The guide in `docs/local-cloudflare-guide.md` for starting the node APIs, building and serving the frontend, and sharing the local app through a Cloudflare tunnel.
- **How we verified it:** The guide's API routes and preview settings were checked against the project configuration. I started a tunnel during setup and identified the Vite host setting it required.

## Entry 21

- **Date:** 2026-12-04
- **Member:** Mark Canoso
- **AI tool:** Claude
- **Task:** Evaluate Member 2 implementation gaps, design concurrency and replication architecture, and troubleshoot cloud container access
- **Prompt:**

  > 1. [Attached: MCO2 Workload Split and Roadmap, repomix-output.xml] Evaluate what needs to be done, ask clarifying questions first, then plan the missing implementation with file paths and line numbers.
  > 2. Confirmed design choices: Node 1 as primary write coordinator (Option a), REPEATABLE READ default with READ COMMITTED and SERIALIZABLE comparison, POST and DELETE support, HTTP 200 with "pending" on unreachable peer, additive changes to recovery.js, and local 3-instance MySQL 8.0.46 layout (ports 3306, 3307, 3308).
  > 3. Checked SSH/Proxmox container setup and initial draft backend modules (errors.js, topology.js, config.js, validate.js, txnlog.js, db.js, peers.js).

- **What we used:** The architectural design decisions (primary-copy coordinator with shard fallback, HTTP-only peer boundary, per-transaction isolation levels) and initial draft modules packed into `repomix-output.xml`.
- **How we verified it:** Checked local environment versions (`mysql --version`, `python --version`, `node --version`), reviewed existing repo contracts (`README.md`, `scripts/schema.sql`, `backend/scripts/run-services-cases.mjs`), and verified all design choices against project specifications.

## Entry 22

- **Date:** 2026-12-04 to 2026-12-05
- **Member:** Mark Canoso
- **AI tool:** Gemini (Antigravity)
- **Task:** Set up and troubleshoot local 3-node MySQL 8.0 testing, write teammate setup guide, and draft PR description
- **Prompt:**

  > 1. How do I test the application to ensure everything works, and how do I configure MySQL Workbench / local instances for ports 3306, 3307, and 3308?
  > 2. Diagnosed `db_unavailable` health check errors across ports 3000-3002.
  > 3. Create a step-by-step Markdown setup guide for teammates and write a pull request description for `feature/replication`.

- **What we used:** Added `allowPublicKeyRetrieval: true` in `backend/src/db.js` for MySQL 8.0 `caching_sha2_password` local connections, local multi-instance `mysqld` startup instructions, the Markdown teammate setup guide, and the PR description.
- **How we verified it:** Started all three local MySQL 8.0.46 instances (`3306`, `3307`, `3308`) and three Express backends (`3000`, `3001`, `3002`), verified `/api/health` on all nodes, confirmed transparent cross-shard `GET /api/services/169557224` on Node 3, and confirmed replicated `PATCH` (`departure_delay: 4`, `replication_status: "confirmed"`) from Node 1 to Node 2.
