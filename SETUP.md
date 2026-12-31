# Putting On Pace online

You do this once, in the browser. Everything here fits Cloudflare's free plan. Cloudflare moves its menus around now and then, so names may differ slightly from the ones below.

## 1. Create a Cloudflare account

Sign up at [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up) and confirm your email.

## 2. Create the database

1. In the Cloudflare dashboard, search for **D1** and open **D1 SQL database**.
2. Select **Create Database** and name it `on-pace`.
3. Open the new database and copy its **database ID**, a long code such as `1a2b3c4d-…`. It isn't a secret.
4. Add the ID to `wrangler.jsonc` in this repository, or send it to Claude to add. The section should look like this:

   ```jsonc
   "d1_databases": [
     {
       "binding": "DB",
       "database_name": "on-pace",
       "database_id": "paste-your-id-here"
     }
   ],
   ```

The app creates its own tables the first time it runs.

## 3. Connect this repository

1. In the dashboard, open **Workers & Pages**, then **Create application** and **Import a repository**.
2. Connect GitHub and choose this repository.
3. Use these settings:

   | Setting | Value |
   |---|---|
   | Project name | `on-pace` |
   | Production branch | The branch that holds this app. Use `main` once it's merged there. |
   | Build command | `npm run build` |
   | Deploy command | `npx wrangler deploy` |

4. Deploy. After a minute or two you get an address like `https://on-pace.your-name.workers.dev`.

From then on, every change to that branch goes live by itself.

**Want your own web address?** Set it up now, before you create accounts. Face ID sign-ins are tied to the address, so changing it later means everyone signs in with a recovery code and adds Face ID again.

## 4. Set your setup code

The setup code stops strangers from claiming your app. It creates the first account and then stops working.

1. Open your Worker in the dashboard, then **Settings** and **Variables and Secrets**.
2. Add a variable with the type **Secret** and the name `SETUP_CODE`.
3. Make up a value of at least 12 characters, then save and deploy.

Keep it out of chats and out of this repository.

## 5. Install it on your iPhone

1. Open your app's address in **Safari**.
2. Tap **Share**, then **Add to Home Screen**. If you don't see Share, tap **•••** first.
3. Open **On Pace** from your Home Screen and create your account with the setup code.
4. **Save the recovery code** in your notes or password manager. It's the way back in if Face ID isn't available.
5. Turn on **reminders** when the app asks.
6. In the app's **Settings**, choose **Send a test reminder** and lock your phone straight away. It should arrive about 5 seconds later.

Create the account in the Home Screen app and not in Safari. iPhones keep the two separate, so you would have to sign in twice.

## 6. Invite your friend

In the app, open **Friends** and choose **Invite a friend**. The invite works once and lasts 7 days. They install the app the same way and sign up with the code.

Nothing is shared until you turn it on for a resolution. Your reasons and notes are never shared, and money shows as a percentage unless you choose otherwise.

## If something goes wrong

| What you see | What to do |
|---|---|
| The build fails and mentions D1 or a database | Check the `database_id` from step 2. |
| "Add a secret named SETUP_CODE" | Do step 4. The code needs at least 12 characters. |
| "The setup code only works once" | An account already exists. Sign in, or ask its owner for an invite. |
| Reminders don't arrive | In the app's Settings, turn reminders off and on, then send a test. Check that a Focus mode isn't silencing them. |
| Face ID doesn't work in the Home Screen app | Use your recovery code, then add Face ID again in Settings. |
| Requests fail late in the day | You may have hit a daily free limit. It resets at midnight UTC. |
