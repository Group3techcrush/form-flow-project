# Deploy FormFlow on an Azure Ubuntu VM

This guide takes you from nothing to FormFlow running on the internet with HTTPS (the padlock in the browser), on one Ubuntu virtual machine (VM) in Azure. Follow the parts in order and do not skip a step. Every command is meant to be copied and pasted.

When you finish you will have:

1. A website at an address like `https://formflow-group3.uksouth.cloudapp.azure.com`.
2. A free HTTPS certificate that renews by itself.
3. One command to update the site later, which backs up the database first.

How it works: the VM downloads the code from GitHub and builds the app itself. Five containers run on it: Caddy (HTTPS), Nginx (the website), the API, a one time migration job, and PostgreSQL (the database). Only Caddy is reachable from the internet.

There are two kinds of commands in this guide:

| Where | How you can tell |
|---|---|
| On **your laptop** | The heading says "on your laptop" |
| On **the VM** | The heading says "on the VM". You are on the VM after the `ssh` command in Part 4, and the prompt looks like `azureuser@formflow-vm:~$` |

## Part 0: Keep it free

You asked to pay nothing, so read this part first.

1. A new Azure account gets **12 months of free services**, and students can use **Azure for Students** (credit, no card). Both include one small Linux VM for free, but **only certain sizes** and **only for a limited number of hours per month** (enough for one VM running all month).
2. The sizes that are free are marked **"Free services eligible"** in the portal. Typical ones are `B2pts v2` (ARM64), `B2ats v2` and `B1s`. They have 1 GB of memory, which is why this guide adds swap (extra memory on disk) so the build works.
3. **The rule that matters most**: create the VM from the **Free services** page (Part 2, step 1). That page only offers settings that the free offer covers. A VM created from the normal "Create" button with default settings (for example a bigger size or disk) can cost money.
4. Set a budget alert (Part 1) so Azure emails you if anything ever starts costing money.
5. When the free year or the student credit ends, Azure starts charging for the VM. Before that date, either upgrade knowingly or follow "Remove everything" at the end of this guide.

Azure changes its free offers from time to time. The **Free services** page in your own portal is always the truth: if it disagrees with this guide, follow the portal.

## Part 1: Azure account and a budget alert (in the browser)

1. Open https://portal.azure.com and sign in. If you have no subscription yet, create a free account (or Azure for Students if you have a school email).
2. In the search bar at the top, type **Budgets** and open it.
3. Click **+ Add**. Fill in:
   1. Name: `formflow-budget`
   2. Reset period: Monthly
   3. Amount: `1` (one unit of your currency)
4. Click **Next**. Under Alert conditions set Type **Actual**, % of budget **50**. Put your email in **Alert recipients**. Click **Create**.

Now Azure emails you if charges ever start.

## Part 2: Create the VM (in the browser)

1. In the search bar type **Free services** and open it. Find **Linux Virtual Machine** and click **Create**.
2. **Basics** tab:

| Field | What to choose |
|---|---|
| Subscription | Your free or student subscription |
| Resource group | Click **Create new**, type `formflow-rg`, OK. Everything for FormFlow goes in this group, which makes it easy to find (and to remove later). |
| Virtual machine name | `formflow-vm` |
| Region | One near your users that offers the free size |
| Availability options | No infrastructure redundancy required |
| Security type | Standard |
| Image | **Ubuntu Server 24.04 LTS** (or a newer LTS). If the size below is `B2pts v2`, pick the **Arm64** image; for the other sizes pick **x64**. |
| Size | A size marked **Free services eligible** (for example `Standard_B2pts_v2`) |
| Authentication type | SSH public key |
| Username | `azureuser` |
| SSH public key source | Generate new key pair |
| Key pair name | `formflow-vm_key` |
| Public inbound ports | Allow selected ports |
| Select inbound ports | Tick **SSH (22)**, **HTTP (80)** and **HTTPS (443)** |

3. **Disks** tab: keep what the Free services page selected. Tick **Delete with VM**.
4. **Networking** tab: keep the defaults (new virtual network, new public IP). Tick **Delete public IP and NIC when VM is deleted**.
5. **Management** tab: leave **Auto-shutdown** off (otherwise the website switches off every evening).
6. Click **Review + create**. Check that the price line shows the free offer or 0, then click **Create**.
7. A window appears: click **Download private key and create resource**. A file `formflow-vm_key.pem` is saved in your Downloads folder. **This is the only chance to download it.** It is the key to your server: never share it, never put it in git.
8. Wait until it says "Your deployment is complete", then click **Go to resource**.

About the warning that SSH is open to the internet: that is normal. Your server accepts only your key file, never a password. For extra safety you can later limit SSH to your own IP address (see "Extra safety" at the end).

## Part 3: Give the VM a name (in the browser)

HTTPS certificates need a name, not a bare IP address. Azure gives one for free.

1. On the VM page (**Overview**), find **DNS name**. It says "Not configured". Click it.
2. In **DNS name label** type a unique, lowercase name, for example `formflow-group3`. A green tick means it is free to use.
3. Click **Save**.
4. Go back to the VM **Overview**. **DNS name** now shows the full name, for example `formflow-group3.uksouth.cloudapp.azure.com`. Copy it somewhere: this is **your site address** for the rest of the guide.

In the commands below, replace `YOUR-SITE-ADDRESS` with that full name.

## Part 4: Connect to the VM (on your laptop)

Open a terminal on your laptop and run these one by one:

```bash
mkdir -p ~/.ssh
mv ~/Downloads/formflow-vm_key.pem ~/.ssh/
chmod 600 ~/.ssh/formflow-vm_key.pem
ssh -i ~/.ssh/formflow-vm_key.pem azureuser@YOUR-SITE-ADDRESS
```

The first time, it asks `Are you sure you want to continue connecting (yes/no)?`. Type `yes` and press Enter.

You are on the VM when the prompt looks like `azureuser@formflow-vm:~$`. To leave the VM later, type `exit`.

Tip: so you do not have to type the long command every time, run this once on your laptop (in a new terminal, not on the VM):

```bash
cat >> ~/.ssh/config <<'EOF'
Host formflow
    HostName YOUR-SITE-ADDRESS
    User azureuser
    IdentityFile ~/.ssh/formflow-vm_key.pem
EOF
```

Edit `YOUR-SITE-ADDRESS` in `~/.ssh/config` afterwards if you pasted it unchanged. From then on, `ssh formflow` is enough.

## Part 5: Prepare the VM (on the VM)

1. Download the code:

```bash
git clone https://github.com/Group3techcrush/form-flow-project.git formflow
cd formflow
```

2. Install Docker and add swap (takes a few minutes; it may ask for nothing, just wait):

```bash
scripts/server-setup.sh
```

It ends with `Done. Docker ..., Compose ...`.

3. Log out and back in, so your user may use Docker:

```bash
exit
```

Then on your laptop run the `ssh` command from Part 4 again, and on the VM:

```bash
cd formflow
docker ps
```

`docker ps` must print a header line (`CONTAINER ID   IMAGE ...`) and no "permission denied". If it says permission denied, you skipped the log out.

## Part 6: Create the settings file (on the VM)

```bash
scripts/make-server-env.sh YOUR-SITE-ADDRESS
```

It prints `Created .env for https://YOUR-SITE-ADDRESS`. This file holds new random database passwords made only for your server.

Rules for `.env`:

1. Never share it, never commit it, never paste it into a chat.
2. Never delete it or create it again on a server that already has data: the database only accepts the passwords it was created with. The script refuses to overwrite it for that reason.

## Part 7: Start the site (on the VM)

```bash
scripts/deploy.sh
```

The first run takes about 5 to 15 minutes on a small VM (it builds the website and the API). You will see the steps 1 to 5. At the end it prints:

```
   Live: {"version":"...","commit":"...", ...}

Done. Open https://YOUR-SITE-ADDRESS in your browser.
```

Open that address. You should see FormFlow with a padlock in the address bar.

## Part 8: Create the first admin (on the VM)

The admin console has no sign up page. Create the first staff account on the VM. Replace `alice` with the username you want, and `alice@example.com` with the email you will sign in with. Use an email that is not already used by a normal user account on the site:

```bash
docker compose -f docker-compose.yml -f docker-compose.https.yml exec backend node src/admin.js create alice alice@example.com
```

Type a password (at least 12 characters) twice. Nothing appears while you type; that is normal. Then open `https://YOUR-SITE-ADDRESS/login`, sign in with that email and password, and you are taken to the admin console.

If your staff account was made before staff signed in by email, give it an email once (after updating the site as in Part 9):

```bash
docker compose -f docker-compose.yml -f docker-compose.https.yml exec backend node src/admin.js set-email alice alice@example.com
```

Normal users register themselves on the website.

## Part 9: Update the site later

First merge the changes into `main` on GitHub (the VM always deploys `main`). Then:

```bash
ssh formflow          # or the long ssh command from Part 4
cd formflow
scripts/deploy.sh
```

That one command gets the latest code, backs up the database into `backups/`, builds, runs the database migrations and restarts. The data and the certificate are kept.

## Part 10: Daily care

Run these on the VM, inside the `formflow` folder. First this line, once per login, so `dc` is short for the long Compose command:

```bash
alias dc='docker compose -f docker-compose.yml -f docker-compose.https.yml'
```

| I want to | Command |
|---|---|
| See if everything runs | `dc ps -a` (`migrate` showing "Exited (0)" is correct) |
| See the latest log lines | `dc logs --tail=50 backend` (or `caddy`, `frontend`, `postgres`) |
| Restart the app | `dc restart backend frontend` |
| Make a backup now | `scripts/deploy.sh` also backs up, or see "Backup and restore" in docs/RUNBOOK.md (use `dc` from this table) |
| Check free disk space | `df -h /` |
| Install Ubuntu security updates | `sudo apt update && sudo apt upgrade -y`, then `sudo reboot` if it says a restart is required. The site starts again by itself after a reboot. |

Copy a backup to your laptop (run this **on your laptop**), because a backup that only lives on the VM is lost with the VM:

```bash
scp -r formflow:formflow/backups ~/formflow-server-backups
```

Backups contain personal data: keep them private and never commit them.

**Never** run `docker compose down -v`, `docker volume rm` or `docker volume prune` on the server. They delete the database and the certificates. `dc down` without `-v` is safe.

## Troubleshooting

| What you see | What to do |
|---|---|
| `ssh` says `Permission denied (publickey)` | Use `azureuser@`, the right key file (`-i ~/.ssh/formflow-vm_key.pem`), and run `chmod 600` on it (Part 4). |
| `ssh` hangs and times out | In the portal, VM, **Networking**: an inbound rule must allow port 22. Check that the VM is **Running** in Overview. |
| `docker: permission denied` | Log out and in again (Part 5, step 3). |
| The build stops with `Killed` or `exit code 137` | Not enough memory. Run `free -h`: the `Swap` line must show about 2.0G. If not, run `scripts/server-setup.sh` again. |
| `deploy.sh` says the site did not answer over HTTPS | Run `dc logs --tail=50 caddy`. Messages about a "challenge" failing mean Let's Encrypt cannot reach the VM: ports 80 and 443 must be open (portal, VM, **Networking**) and `SITE_ADDRESS` in `.env` must be exactly the DNS name from Part 3. Fix it and run `scripts/deploy.sh` again. Do not retry in a tight loop: Let's Encrypt limits failed attempts per hour. |
| The browser warns about the certificate | Wait a minute and reload: the first certificate can take a short moment. Use the name, not the IP address. |
| `git pull` fails in `deploy.sh` | Files on the VM were edited by hand. Run `git status` to see which, then `git restore <file>` (this throws away the hand edits) and run `scripts/deploy.sh` again. |
| `make-server-env.sh` says `.env already exists` | That is a protection, not an error. Keep the existing `.env`. |
| Admins are signed out straight after signing in | You opened the site with `http://` or by IP. Always use `https://YOUR-SITE-ADDRESS`. |

More checks are in the Troubleshooting section of docs/RUNBOOK.md. In those commands, use the `dc` alias from Part 10.

## Extra safety (optional, recommended)

Limit SSH to your own internet connection: in the portal open the VM, **Networking**, click the rule for port **22**, set **Source** to **My IP address**, and **Save**. If your home IP address changes, update the rule the same way, or SSH stops working (the website keeps working).

## Remove everything (when the project is over)

This deletes the VM, its disk with the database, the IP address and the name, permanently. Back up first and copy the backup to your laptop (Part 10).

1. In the portal search for **Resource groups** and open `formflow-rg`.
2. Click **Delete resource group**, type `formflow-rg` to confirm, and click **Delete**.

After that nothing from FormFlow is left in Azure and nothing can cost money.
