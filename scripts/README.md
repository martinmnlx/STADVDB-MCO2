# Database setup notes

Run these steps for each of the three nodes (server0 = Node 1, server1 = Node 2, server2 = Node 3). The same `schema.sql` runs unchanged on every node.

Never write passwords, node logins, ports or real `.env` values in this file or in Git. The values for the angle-bracket placeholders (`<admin-user>`, `<node-host>`, `<ssh-port>`, `<app-user>`, `<subnet>`) are in the team credentials sheet.

Before you start: all three node containers must be running (Proxmox > the container > Summary shows "running"). When a node was stopped, SSH to it failed with "Network is unreachable".

## 1. Copy schema.sql to the node

Run this on your laptop, in the repo folder (not on the node):

```sh
scp -P <ssh-port> schema.sql <admin-user>@<node-host>:~/
```

Each node has its own `<ssh-port>`, so repeat the command three times. `scp` uses a capital `-P`; `ssh` uses a lowercase `-p`.

If SSH is not reachable from your network, use the node's console in Proxmox instead: run `nano ~/schema.sql`, paste the script, then save with Ctrl+X, Y, Enter.

## 2. Create the database and table

Log in to the node, then run the script:

```sh
ssh -p <ssh-port> <admin-user>@<node-host>
sudo mysql < ~/schema.sql
```

The prompt must show the node's name (for example `...@stadvdb-s02-06-server1`), not your laptop. `sudo` asks for the admin user's password. `~` on the node is the admin user's home folder, where `scp` put the file.

`schema.sql` starts with `DROP TABLE IF EXISTS services`, so running it again erases the loaded data. Only rerun it on purpose, to reset a node.

## 3. Give the app account access

The app account is a separate account for each host, so grant it for both `localhost` and the private subnet:

```sh
sudo mysql -e "GRANT SELECT, INSERT, UPDATE, DELETE ON stadvdb_mco2.* TO '<app-user>'@'localhost';"
sudo mysql -e "GRANT SELECT, INSERT, UPDATE, DELETE ON stadvdb_mco2.* TO '<app-user>'@'<subnet>.%';"
```

The account must already exist; `GRANT` fails with ERROR 1410 when it does not. The grant must name `stadvdb_mco2`. Our first grants named the old `mco2` database, which gave ERROR 1142 on the table. Check what the account has:

```sh
sudo mysql -e "SHOW GRANTS FOR '<app-user>'@'localhost';"
```

## 4. Check the table is identical on all nodes

```sh
sudo mysql -e "SHOW CREATE TABLE stadvdb_mco2.services\G"
```

Compare the output from the three nodes. They must match.

## 5. Check the app account can reach the table

On each node:

```sh
mysql -u <app-user> -p -e "SELECT COUNT(*) FROM stadvdb_mco2.services;"
```

Enter the app password when asked. Before any data is loaded, the result is `0`.

Then test from each node to the other two (6 logins in total), using the other node's private IP:

```sh
mysql -h <other-node-private-ip> -u <app-user> -p -e "SELECT COUNT(*) FROM stadvdb_mco2.services;"
```

## Common errors

- `Network is unreachable` on ssh/scp: the node's container is stopped. Start it in Proxmox.
- `no such file or directory: ~/schema.sql` on your laptop: you ran a node command on the laptop. Check the prompt.
- `ERROR 1142 ... SELECT command denied`: the grants name the wrong database. See step 3.

## 6. Load the extract

The extract is 21,000 July 2026 departure rows. `make_extract.py` keeps rows that have a departure time, drops cancelled departures, drops delays of 1,380 minutes or more, and forces in the two test keys. It stops if the full-month counts (1,746,207, then 1,646,933, then 1,646,638) do not match.

Make it on your laptop, in the repo folder:

```sh
python3 scripts/make_extract.py services-2026-07.csv.gz scripts/extract.csv --target 21000 --seed 42
```

It prints the shard counts. For seed 42, Node 2 (Sprinter) has 9,700 rows and Node 3 (all other types) has 11,300.

Copy the files to each node into one folder. `reset_seed.sh` also needs `checks/check5_row_hashes.sql` beside it. Run this from the `scripts` folder, once per node, with that node's `<ssh-port>` and `<node-host>`:

```sh
ssh -p <ssh-port> <admin-user>@<node-host> "mkdir -p ~/mco2/checks"
scp -P <ssh-port> reset_seed.sh load_extract.sql extract.csv prune_node2.sql prune_node3.sql <admin-user>@<node-host>:~/mco2/
scp -P <ssh-port> checks/*.sql <admin-user>@<node-host>:~/mco2/checks/
```

The load uses `LOAD DATA LOCAL`, so the server's `local_infile` must be on, and `reset_seed.sh` refuses to run when it is off. Check it, and turn it on only for the load:

```sh
sudo mysql -e "SHOW VARIABLES LIKE 'local_infile';"
sudo mysql -e "SET GLOBAL local_infile=1;"
# after the load:
sudo mysql -e "SET GLOBAL local_infile=0;"
```

On the node, in `~/mco2`, run `./reset_seed.sh N`, where N is 1, 2 or 3:

```sh
./reset_seed.sh 1
```

The script refuses to run when the hostname does not end in `server0`, `server1` or `server2` for that node. It then clears the table, loads `extract.csv`, prunes the shard (`prune_node2.sql` or `prune_node3.sql`; Node 1 keeps every row), checks the row count and writes `hashes_node<N>.txt`. The shard rule lives only in the prune scripts, and `checks/check4_shard_rule.sql` checks it separately. Each run ends with `OK: Node N has <rows> rows`:

| Node | Rows |
|---|---|
| 1 | 21000 |
| 2 | 9700 |
| 3 | 11300 |

Running `./reset_seed.sh N` again resets that node, because it clears the table first. Do not rerun `schema.sql` to reset: it drops the table.

After all three nodes load, run checks 2 to 5 from `checks/`. The top of each file says where to run it and how to compare the outputs.
