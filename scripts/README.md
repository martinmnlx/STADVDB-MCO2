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

## Still to add

- Seed script: load Node 1 with the full extract, then each shard by the shard rule.
- Verification: counts add up, no key on both shards, every row obeys its shard rule, contents match Node 1.
- Reset command.
