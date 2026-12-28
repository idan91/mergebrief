# Review a pull request

You read a pull request's brief in the MergeBrief web app, decide its risk flags, draft comments, and submit one review to GitHub under your account. Your review work stays private until you submit it.

The usual path:

1. Open your instance, click **Sign in with GitHub**, and open a pull request from your Inbox on Home ([Find a pull request](#find-a-pull-request-on-home)).
2. Read the brief group by group, and tick **Viewed** on each chunk you read ([Read a brief](#read-a-brief)).
3. Address or dismiss each flag in the group's **Risk surface** list ([Act on risk flags](#act-on-risk-flags)).
4. Leave draft comments on the diff ([Comment](#comment)).
5. Click **Submit**, choose **Comment**, **Approve** or **Request changes**, check **Preview review**, then click **Submit review** ([Submit your review](#submit-your-review)).

A few actions write to GitHub at once instead of waiting for submit, and this page says so where they come up: replying to a thread, resolving one, attaching an image, and the actions on your own draft pull request. Words in bold are the labels you see on screen. The [glossary](../glossary.md) defines the product's terms.

## Sign in

1. Open your instance's address.
2. Click **Sign in with GitHub** and approve the App on GitHub.
3. You land on Home.

If you see "This GitHub account isn't allowed on this instance", ask whoever runs it to add you. A link to a brief brings you back to that brief after you sign in.

## Find a pull request on Home

Home holds a box to paste a pull request URL and your Inbox, the list headed **Briefs**. It lists every pull request you can reach in repositories where the MergeBrief App is installed, plus the ones you pasted.

### Read the attention line

The line above the list counts what is waiting on you, for example "3 pull requests need your attention" followed by "1 changed since you reviewed it, 2 are new." When nothing is waiting it reads **You are all caught up**.

Each row carries a review mark:

| Mark | Meaning |
| --- | --- |
| **New** | You have not opened it. |
| **Updated since your review** | It has new changes since you submitted a review. |
| **In progress** | You started reviewing but have not submitted. |
| **Reviewed** | You submitted a review and nothing changed since. |

**Yours** marks a pull request you opened. A row can also show where its brief stands (**Queued**, **Generating**, **Held**, **On demand**, **Failed**, **Capped**, **Waiting**), **New commits** when GitHub has commits the brief does not cover, its place in a stack such as **2 of 4**, or **Added from a URL**.

### Choose what the list shows

The controls above the list:

- **View**: **Needs you first** puts open pull requests that are new, updated or in progress at the top, and the rest under **Not waiting on you**. **Mixed** keeps one list in sort order.
- **Status**, **Repository** and **Review** filter the rows. Merged and closed pull requests are hidden until you pick them under **Status**.
- **More filters** holds **Author** (**Everyone**, **Mine**, **Others**), **List** (**Inbox** or **Archived**) and, when you reach more than one installation, **Installation**.
- **Show** switches between **All** and **Held** rows. It appears when some pull request is held.
- **Sort** orders by **Updated**, **Generated** or **Created**, **Newest first** or **Oldest first**.
- **Clear** resets the filters.

On a narrow screen the filters fold behind one **Filters** button.

### Search

Type in **Search title or number**, or press `/` to jump there. The search matches titles and pull request numbers. When nothing matches in the current view but something matches elsewhere, the page says where and offers **Show all matches**, **Show archived matches** or **Show matches outside the archive**.

### Archive a pull request

Archive a row you are done with. It leaves your Inbox and comes back by itself when a new brief lands.

1. Hover the row, or move to it with `J` and `K`, and open **More actions**.
2. Click **Archive**. **Undo** appears next to the heading.

To see archived rows, set **More filters** > **List** to **Archived**. Click **Unarchive** in a row's menu to bring it back. To act on several rows, click **Select**, tick the rows, then use **Archive** or **Unarchive** in the bar.

**More actions** also holds **Copy link** and **Open on GitHub**. A repository admin also sees **Delete**, which removes every brief of that pull request and every reviewer's review session. It cannot be undone.

### Add a pull request by its URL

Use this for a repository where the App is not installed.

1. Paste the pull request's address into **Paste a pull request URL**, or press `U` to jump there.
2. Click **Generate brief**.

MergeBrief reads the pull request with your own GitHub access and opens its page. The row is marked **Added from a URL**. MergeBrief never writes to GitHub for it and posts no Entry comment. A later push does not brief it by itself: when the row shows **New commits**, open **More actions** and click **Regenerate**, or paste the URL again.

## Read a brief

Open a row to read its brief. Under the header, the page starts with the **Overview**, the brief's own summary. A card beside it shows the split of changed lines, your review progress and how the brief was generated; on a narrow page these are rows under the Overview. Below are rows you can open for the **Product diff**, the **Intent check**, the **Conversation** and the **Original description**. Images, videos and diagrams from the description show as a line of thumbnails under the rows; click one to open it full size. The change groups with their chunks follow, with the sidebar beside them.

### Read the high-level explanation

An explanation says in plain words what the pull request changes for the people who use it. It shows at the top of **Full brief** when an Operator has [turned it on](../self-host/spend-cap.md#high-level-explanations).

While explanations are off for the whole instance, a line in that place says so. An Operator can open the setting from it. Click **Dismiss** to hide the line until you close the browser tab.

You can request an explanation on an open or merged pull request while its latest brief still matches the base and head commits. A pull request closed without merging keeps any saved explanation.

To get one, click **Explain this pull request**. One click starts one shared run, or several for a very large pull request, which may be billed. Everyone who can open the pull request sees the result. You can keep reviewing while the run is going: the page stays as it is until the explanation is ready. The explanation then appears by itself, in place of the **Overview**, and your place on the page stays where it was. The card joins the rows in one panel, called **Code review**. The Overview moves to a row under **Code review**, called **Brief overview**, and the thumbnails move to a row called **Media**. If a run fails, the page says why and offers **Try again** when another try can help. A failed run still counts, and trying again starts another.

It opens with up to five facts:

- **Type** says whether it is a bug fix, a feature or another kind of change.
- **Area** names the part of the product and says what it is.
- **Why** gives the reason for the change. When the title, the description and the ticket give none, it says so.
- **Check first** names the one thing to confirm first. Click **Go to it** to jump to the change it is about.
- **Goals** counts how many stated goals the change meets and how many changes the description doesn't mention, and names up to three of those. They come from the Brief's Intent check. Click **See Intent check** to open it.

A word with a dotted underline is a product term: point at it, tab to it or tap it to read what it means. When the main change is a new order of steps between parts of a system, the explanation also gets one diagram of them, with the new and changed steps marked.

Each main change then has a short text and, where it helps, a small comparison, list, table or order of steps. **How it works** opens a line on how the code does it. A change to a screen can show the before and after pictures from the pull request's description. **Smaller changes** lists the rest worth knowing, one row each with a link to the code; on a phone, tap a row to open it. Check it against the code before relying on it:

1. Open **Snippet** on one change, or **Show snippets** for all of them. The header names the file and its lines. A snippet marked **Before PR** shows the earlier code.
2. Click a link beside **In the code** to go to those lines in the diff. Click **Back to explanation** at the bottom of the page, or use Back in your browser, to return to where you were. Reading a snippet does not mark a chunk viewed.
3. A line at the end counts the changes left out because they could not be tied to the code. Another counts the files whose contents the explanation did not read, such as generated ones; click it for their names. Open those in the diff if you need to check them.

A pull request too large for the model to read at once is read in parts. Its explanation groups the changes under **Changes by area**, each area with its own main changes and smaller changes, and can take several minutes. When a part could not be explained, its files count as not read. A line at the end lists the change groups that could not be tied to a verified passage, including groups that did not fit beside a shared file. Click it for their names.

If an explanation fails to open after an upgrade, reload the tab. If it still fails, ask your operator to check that every API process has been upgraded.

An explanation covers the main changes and lists the smaller ones. Without areas, both are in the order of the change groups. It can leave out a change nobody would notice, such as moved code, so search **This PR** in the sidebar for the rest. The search finds change groups and files, each under its own heading. If the brief changed after the explanation was written, the page says it may be out of date and offers **Explain again**.

### Save a change for later

Click **Save for later** on a change in the explanation, or the bookmark on a change group. It is saved at once. Add a note in the box that opens if you want one, then press Enter or click away. Click the bookmark again to edit the note or choose **Remove**. Emptying the note keeps the change saved.

Once something is saved, a bookmark with a count shows in the header. Click it to see the list with your notes, then click a title to go to that change. Only you can see the list and your notes. **Submit** reminds you how many changes are saved and never posts them.

Saved changes stay with you when new commits arrive. The list says when the code changed since you saved it, and when a change is not in the current version. Saving a change does not mark its code viewed, and does not resolve a flag or a discussion.

### Read the header

The header names the pull request, its state, its author and its branches. Below it:

- **Core lines** counts the lines in core chunks. Click it to compare with **All lines**.
- **Unattributed** appears when the model left some changed lines out of every group. Click it to jump to that last group.
- **Chunks** and **Flags** count the brief's chunks and risk flags.
- **Submit** opens the submit dialog. Its count is your draft comments.

**Generated by**, beside your review progress, names the provider and model. On a phone it is under the title. Open **Brief details** beside it for the commit range, the span, the line counts, the provider and model, and which repo config files applied.

### Check the repo config

A **Repo config** chip appears beside **Brief details** only when something went wrong with the repository's `.mergebrief/` files: a file that did not apply, a warning, or a custom attribute that collided with a built-in name. Open it to see each file, **Applied** or **Not applied**, and the reason. When all is well, the same list is under **Brief details**. Fixing the files is the code owner's job ([Configure your repository](../repo-config/README.md)).

### Move through a stack

When the pull request is part of a stack, the header shows a stack chip with arrows. The arrows open the previous and next pull request in the stack. Click the chip to list every pull request in it. When the stack changed after the brief was generated, the list says **Stack changed since this brief was generated** and lets you switch between **Now** and **At generation**.

### Read change groups

A change group is a set of changes that together do one thing. Each group card shows:

- its title and its place, such as **Group 2 of 5**;
- its category after **Dominant:**, and sometimes **Secondary:**. Categories are **Bug fix**, **Logic refactor**, **Move with edits**, **Library bump**, **Pure move**, **New feature**, **Dependency update** and **Schema change**;
- its chunk count as core and supporting, such as "2 core · 3 supporting";
- the **Risk surface** list of its flags.

A core chunk holds the group's intent. A supporting chunk serves it, such as a test, a doc or a config change. Each chunk is labelled **Core** or **Supporting**, with its kind of content: **Implementation**, **Test**, **Doc**, **Spec**, **Config** or **Generated**.

When the model could not decide a group's category, the card says so and offers a button for each candidate. Click the one you agree with. Your pick shows as **Set by you, recorded on the receipt**.

The sidebar lists the groups. Click one to jump to it. Its **This PR** tab shows each group's chunks and which you marked viewed.

### Read every chunk in order

Click **Start read-through** on the reading toolbar. It shows one group's chunks at a time on a wide column, starting at the first chunk, so you can walk the brief end to end in its reading order. The summary, toolbar, conversation and sidebar are hidden.

1. From **Changes only**, choose **Show in Full brief** first.
2. Move with `J` and `K` by chunk, and `Shift`+`J` and `Shift`+`K` by group. Press `V` to mark a chunk viewed and move on.
3. Press `S` to show or hide the group's context: its concern, role and the active chunk's risks.
4. Press `Esc` to close the context, then `Esc` again to leave. Or click **Leave the read-through (Esc)** on the pill at the top.

To start at the chunk you are on instead of the first one, press `Z`. Hover or focus **Keys** in the corner for a reminder of the keys.

### Mark a chunk viewed

Tick **Viewed** on the chunk's header. The chunk collapses. Untick it to open it again.

In a read-through, press `V`, or click **Mark viewed** at the bottom. The chunk collapses and the next one opens.

Viewed marks are yours alone. They count toward "chunks read" on your review, and an unviewed core chunk shows up in the **Before you submit** list.

### Collapse supporting chunks

Click **Collapse supporting** on the reading toolbar to fold every supporting chunk, so only the core ones stay open. Click again to open them all. You can still open any chunk on its own.

A chunk with more than 750 changed lines starts closed, marked **Large diff**. Click **Show diff** to open it.

### Switch between unified and split diff

Press `D`, or click **Switch to split view** at the foot of the sidebar. The same control then reads **Switch to unified view**. A chunk that only adds lines stays unified. MergeBrief remembers your choice.

### Read on a phone

The page fits a phone. The bar at the bottom holds **Brief controls**, your place in the brief, and one chunk either way.

- **Brief controls** opens a sheet with the counts, **Start read-through**, **Collapse supporting**, the compare controls and **Filter threads**.
- Each chunk's **Chunk actions** menu holds **Comment on file**, **Copy file path**, **Copy link to this chunk** and **Open on GitHub**.

Held sideways, the phone keeps one row stuck at the top with the current chunk, its **Viewed** box and its menu.

## Act on risk flags

A flag is one risk attribute firing on one chunk, such as **Touches auth**. It describes the change and never judges it. [Risk flags](./risk-flags.md) explains each attribute and how to check it.

You decide on each flag in one of two ways. Both work only in the browser, signed in: an API token cannot address, dismiss or reopen a flag.

### Address a flag with evidence

1. In the group's **Risk surface** list, tick the box of each file whose flags you checked.
2. Click **Address selected**.
3. Pick the evidence in **Address risk with evidence**:
   - **Linked comment**: one of your review comments that deals with it.
   - **Reviewed related chunk**: each selected flag links to the chunk it sits on.
   - **Manually verified**: say what you checked in **What did you verify?**
4. Click **Mark addressed**.

### Dismiss a flag

1. Tick the files in **Risk surface**, then click **Dismiss selected…**.
2. Write why the flag does not apply here. The reason appears on your receipt exactly as you write it.
3. Click **Dismiss with reason**. A reason under 12 characters gets a warning first: click **Dismiss anyway** to keep it.

### Reopen a flag

An addressed or dismissed flag shows dimmed, with **Reopen** beside it. A file whose flags are all decided folds under the group's resolved count. Click **Reopen** to put a flag back on the open list.

A decision sticks to the flagged code, so it carries to the next brief. If a later push changes that code, the flag comes back as needing a re-look ([Check carried-over work](#check-carried-over-work)).

## Comment

Comments you write on the diff are drafts. They stay private in your review session until you submit, then post to GitHub together as one review.

### Comment on a line or a range

1. Click the narrow column just left of the code, where the `+` or `-` sign sits. Drag down that column to cover several lines.
2. Write the comment. The editor has **Write** and **Preview** tabs, a formatting bar, and **Insert suggestion** to propose a code change.
3. Click **Start review** for your first draft, or **Add review comment** after that. `Ctrl`+`Enter` or `Cmd`+`Enter` does the same.

You can also select lines first: click a line number, then `Shift`+click another to extend. Then click the sign column inside the selection, or press `Enter`. From the keyboard, move with `↓` and `↑` along a focused diff, press `Space` to select and `Enter` to comment.

### Comment on a file

Click the comment icon in the chunk's header, labelled **Comment on file** on hover. On a phone, use **Chunk actions** > **Comment on file**.

### Attach an image

Paste or drop an image into the comment, or click **Attach image**. MergeBrief pushes it to the repository's `mergebrief/attachments` branch so GitHub can show it. PNG, JPEG, GIF and WebP are accepted, up to 10 MB each. It needs the App installed on the repository with write access to its contents, and no branch rule on `mergebrief/*` ([Images in review comments](../self-host/attachments.md)).

### Edit or delete a draft

Your drafts show on the diff marked **Draft**. Click **Edit** to change one, or **Delete**, then **Delete draft**, to remove it. Deleting a draft works only in the browser. A comment already on GitHub can no longer be edited or deleted here.

### Read and reply in the Conversation

The **Conversation** section in the summary shows the pull request's reviews and comments from GitHub. Threads on lines also show inline on the diff. **New since this brief** marks what came in after the brief was generated. Press `C` to jump to the section.

To reply, open a thread, write in the reply box and click **Reply**. A reply posts to GitHub at once, under your account. **Reply & resolve** posts and resolves the thread in one go.

To quote, click **Quote reply** on a comment. Or select text in a thread and press `R` to quote the selection into the reply box.

### Resolve a thread

Click **Resolve** on a thread, or **Unresolve** on a resolved one. The change happens on GitHub at once.

### Filter the conversation

Open **Filter** on the reading toolbar to narrow the threads by **Verdict** and **Reviewer**, or to show **Only each reviewer's latest**. The filter also hides inline threads; the toolbar counts how many it hid.

## Pick up after new pushes

When the pull request gets new pushes, MergeBrief writes a new brief. Your review session carries over: viewed marks, drafts and flag decisions follow the code they were on.

### Compare with your last review or the previous brief

The header has two controls:

- **View**: **Full brief** shows the whole pull request. **Changes only** shows just what changed, grouped and reviewable in place.
- **Compare**: **Your last review** compares with the commit you last submitted a review at. **Previous brief** compares with the brief before this one. **Off** compares with nothing.

A brief opens on **Full brief** with **Off**. With a comparison on in **Full brief**, changed lines are highlighted and a group card says how many of its files changed. In **Changes only**, click **Show in Full brief** to see a change in context.

If a summary is missing, read the comparison directly. When you enter **Changes only** without choosing a comparison, MergeBrief prefers **Your last review**, then **Previous brief**.

Once MergeBrief receives the submitted review from GitHub, **Your last review** can use its commit. If neither baseline exists, stay in **Full brief**. Reading or previewing a review leaves the checkpoint unchanged.

### Step through the changes

With a comparison on, the reading toolbar shows how many changes there are, with previous and next arrows. Each click jumps to the next changed spot and wraps around at the end.

### Check carried-over work

When your review carries to a new brief, a bar on the brief says so. "Your review carried forward" with "nothing needs a re-look" means every decision still holds. Otherwise it lists each item to look at again:

| Item | What happened | What to do |
| --- | --- | --- |
| **Draft comment lost its lines** | The lines your draft was on changed. | **Re-anchor** it, or **Delete draft**. |
| **Flagged code changed after your decision** | The code under a flag you addressed or dismissed changed. | Check the new code, then **Address** or **Dismiss** again. |
| **Evidence for your decision is gone** | The comment or chunk you linked as evidence is not in this brief. | **Address** with new evidence, or **Dismiss**. |

When a draft's file left the brief, the draft can only be deleted.

### Re-anchor a draft

1. Click **Re-anchor** on the item. A **Re-anchor mode** banner appears.
2. Click or drag across the new lines for the draft.
3. Press `Esc` or click **Cancel re-anchor** to stop.

Re-anchoring works only in the browser.

### Open an earlier revision

The sidebar's **Revisions** tab lists every brief of the pull request, with the newest marked **Latest**. Click one to read it. An earlier revision is marked **Read-only**.

When GitHub has commits the brief you are reading does not cover, a **Newer commits** chip appears. Click it to see where the new brief stands, and **Go to new brief** when it is ready.

## Submit your review

1. Click **Submit** in the header.
2. If anything is unresolved, **Before you submit** lists it. Click an item to jump to it, or click **Continue**. It is advice: you can submit with open items.
3. Choose the outcome: **Comment**, **Approve** or **Request changes**. Write a review comment if you want one.
4. Leave **Include Receipt on GitHub** off to keep counts private. Turn it on for this review only if you want to share them.
5. Choose **Preview review**. Check the account, pull request, commit, outcome, text, comments and fallback body. A comment GitHub cannot anchor can appear in the body with its path.
6. Choose **Submit review** to send the preview to GitHub. If the review changes or the ten-minute preview expires, preview again.

An Operator can allow previews while sending is disabled. Preview alone never posts anything or moves **Your last review**. If GitHub does not confirm the delivery, the button reads **Check again**. Click it: MergeBrief asks GitHub what happened to that review and never submits it twice. The comments in it stay locked until GitHub answers. If the review never got there, they are drafts again and you can preview it once more. If it is still open on GitHub, submit or discard it there, then click **Check again**. A review you submit there holds only its inline comments: your review comment and any comment that was to go in the body stay in MergeBrief as drafts.

GitHub does not let you approve or request changes on your own pull request. On your own, choose **Comment**.

### Before you submit

The list groups what is still open:

| Group | Clears when |
| --- | --- |
| **Open risks** | You address or dismiss the flag. |
| **Addressed without evidence** | You address it again with evidence. |
| **Thin dismissal reasons** | You give a longer reason. |
| **Unreviewed core chunks** | You mark the chunk viewed. |
| **Unread unattributed lines** | You mark the unattributed chunk viewed. |
| **Draft comments** | Listed so you can check them before they post. |

### Check the receipt

**Verification receipt** shows your review as it stands: chunks read, flags addressed, dismissed and open, and your comments. It is **Not an approval**. Its tabs are **Generation**, **Open risks**, **Read marks**, **Comments**, **Not checked** and **Raw**. **Generation** is left out when the brief does not record how it was made.

The Receipt stays in MergeBrief. By default the signature just says “Submitted with MergeBrief”. If you opt in to sharing counts, the preview shows the signature that will appear on GitHub.

```text
Submitted with MergeBrief: 12/14 chunks read · 3 flags addressed · 1 dismissed · 0 open · 2 comments
```

Under **Reviews shared through MergeBrief**, the author can revisit confirmed reviews on the original revision, including the text, comments, any counts shared at the time and the GitHub link. A later push leaves that history intact. Drafts, unconfirmed previews, plan wording and private explanations for flag decisions stay out of it.

### Submit against an older revision

When the pull request got new commits after the brief you read, the dialog warns that your comments anchor to the revision you reviewed and may show as outdated on GitHub. Tick **Submit against the reviewed revision anyway** to go ahead, or close the dialog and move to the newer brief first.

## Self-review your own draft

When you open your own draft pull request, the header shows **Self-review: your draft**. Submitting a review is locked until the pull request is ready, so the header offers **Mark ready for review** instead of **Submit**.

1. Read your brief and leave drafts as notes for yourself or your reviewers. Click **Post** on a draft to post it to GitHub now.
2. Click **Mark ready for review**.
3. **Before marking ready** lists the risk flags on the brief, stated asks it did not find in the diff, intent tensions, and your unposted drafts. Click **Mark ready anyway**, **Keep self-reviewing**, or the button that posts your drafts first and then marks the pull request ready.

Marking ready needs the App's **Contents: Read & write** permission on the repository.

## When there is no brief yet

The pull request page tells you why there is no brief and what can start one.

| Page says | Why | What starts it |
| --- | --- | --- |
| **No brief for this push yet** | The push is held: a trigger condition is not met. The page lists each one under **Waiting on** or **Needs a change first**. | The conditions passing, or **Generate brief**. |
| **Brief available on demand** | The author is not trusted on this repository yet. | **Generate brief**, once. After that every push is briefed as usual. |
| **Brief generation failed** | Generation failed. The page says why and whether a rerun can help. | A new push, or **Regenerate brief**. |
| **Daily generation cap reached.** | The instance hit its daily cap. | The next push after the reset ([Cap daily generation spend](../self-host/spend-cap.md)). |

**Generate brief**, **Generate on every push** and **Regenerate brief** need push access to the repository, the App installed on it, and an open pull request. Without push access, ask someone who has it. The [CLI](./cli.md) has the same actions.

### Generate a held push

Click **Generate brief** on the page, or **Generate brief** in the row's **More actions** menu on Home. It briefs this push now. Later pushes still wait for their conditions ([Trigger conditions](../repo-config/trigger-conditions.md)).

### Generate on every push

Open **More ways to generate**, next to **Generate brief**, and pick **Generate on every push**. It briefs this push now and every later push, whatever its conditions. To turn it off, untick **Generate on every push** in the row's **More actions** menu on Home.

## Keyboard shortcuts

Press `?` on Home or on a brief to list the shortcuts. Shortcuts stand down while you type in a field.

### On a brief

| Key | Does |
| --- | --- |
| `J` / `K` | Next / previous chunk |
| `Shift`+`J` / `Shift`+`K` | Next / previous group in reading order |
| `C` | Jump to the Conversation section |
| `S` | Toggle the sidebar; in a read-through, show or hide the group context |
| `R` | Quote selected thread text into the reply box |
| `D` | Switch between unified and split diff |
| `Z` | Start a read-through at the current chunk, or leave it |
| `V` | In a read-through, mark the current chunk viewed and advance |
| `↓` / `↑` | Next / previous line of the focused diff |
| `Enter` | Comment on the focused line |
| `Esc` | Close a dialog; in a read-through, hide the group context, then leave |
| `?` | Toggle the shortcuts list |

### On Home

| Key | Does |
| --- | --- |
| `J` / `K` | Move the cursor down / up the list |
| `↓` / `↑` | Move the cursor, with focus in the list |
| `Enter` | Open the brief under the cursor |
| `X` | Select rows |
| `/` | Search the briefs |
| `U` | Focus the URL box |
| `Esc` | Close a menu or the shortcuts list |
| `?` | Toggle the shortcuts list |

### Turn off letter and symbol shortcuts

If you use speech input, or a stray key keeps setting shortcuts off, untick **Letter and symbol shortcuts** at the top of the shortcuts list. Keys pressed on their own, such as `J` or `?`, then do nothing, and the list dims them. `Esc`, `Enter` and the arrow keys keep working. The choice is saved in this browser.

## Settings

Open the account menu at the top right and click **Settings**.

### Create an API token

The **API tokens** tab makes tokens for the [CLI](./cli.md#create-a-token) and for agents.

1. Click **New token**.
2. Enter a **Token name**.
3. Pick a **Scope**: **Read only**, **Read and review in MergeBrief**, or **Read, review, and post to GitHub**. The scope is fixed for the token's life, so pick the least it needs.
4. Pick when it **Expires**: **30 days**, **90 days**, **1 year** or **No expiry**.
5. Click **Create token**, then **Copy token**. It is shown once.

A token acts as you in every organization you reach. Click **Revoke** to stop one; anything using it stops working.

### See today's runs

Operators of the instance also see an **Instance** tab. On **Overview**, **Daily runs** shows how many generation runs started today and when the count resets ([Cap daily generation spend](../self-host/spend-cap.md#see-todays-count)).

**Overview**, **Connections**, **Generation**, **Access** and **Data** list every key of the instance config, its value, and where it lives: **Database** for a value saved here, **Config file**, **Environment** or **Default**. **Connections** lists each service once, in three groups: the model providers Anthropic, OpenRouter and OpenAI; the ticket trackers Notion, Jira and GitHub Issues, each with its boards or projects behind **Manage** on its own row; and the GitHub token for pull requests added by URL. Each row says where its key or token stands. A key or token saved here shows its last four characters only, and one the worker has not yet sealed into a Connection, such as the URL fallback token before the worker's first start with it set, shows the name of its variable, never its value. These settings are changed here: the daily cap and the version check on **Overview**; the accounts and the people on **Access**; the generator's provider, model and effort, which save together, full regeneration and the advanced settings, the trigger conditions and the draft wait on **Generation**; the model provider keys, the Notion and Jira credentials, the Jira link hosts, the trackers and link fetching on **Connections**; and the attachment limits and the two retention windows on **Data** ([Where each setting lives](../self-host/configuration.md#where-each-setting-lives)). A model provider's key is saved, replaced or removed on **Connections** ([Replace or remove the provider key](../self-host/secrets.md#replace-or-remove-the-provider-key)). When a provider refused the key in use at its last check, **Connections** carries a **1 failing** mark, counting each such provider (the number alone on a phone), and a band under the header on Home and on each brief links to it. Every other key is read-only and sits under **Set on the host**, at the foot of its sub-tab: to change one, edit the file on the host and apply it ([Apply a change](../self-host/configuration.md#apply-a-change)). When `mergebrief.config.yaml` still sets a line that moved to the database, a **Leftover settings** band above the sub-tabs counts those lines and **Show them** lists them. The band counts an environment variable the same way once a Connection holds its key or token. A line that was in the file on the first start after its setting moved was copied into the database then; a line added or edited after that was never copied, and no service reads it either. Change the setting here, and remove the lines from the file before the next minor release, which will not start while they are there. The address names the open sub-tab, so a reload or a shared link opens the same one.

### Change the daily cap

Operators change the most runs the instance starts in one UTC day on the **Instance** tab, on **Overview**, in the **Daily cap** row ([Cap daily generation spend](../self-host/spend-cap.md)). A change applies to the next run, with no restart.

1. Type a whole number, 1 or more. To run with no cap, tick **No daily cap** instead.
2. Click **Save**, or press Enter in the field. **Cancel** puts the saved value back.

**Check:** the row says **Saved**, and **Daily runs** above it counts against the new cap.

Raising the cap or lifting it is a loosening change: on an instance whose host sets a passphrase, the page asks for it, as it does when a person is added, below. Lowering the cap never asks. Every save needs a recent sign-in, as the people's do.

If another Operator saved a different cap while you were typing, nothing is saved. The row shows both values: **Keep** takes the saved one, and **Review my** leaves yours in the field to save again. A value you have not saved stays in the field while you move between sub-tabs, and the browser warns before you leave the page with one.

### Change the draft wait

Operators change how long a draft pull request waits after a push before it is briefed again on the **Instance** tab, on **Generation**, in the **Draft wait** row under **Trigger conditions**. A change applies to the next push, with no restart.

1. Type a number of seconds above 0, such as `90` or `0.5`. Empty the field for no extra wait.
2. Click **Save**, or press Enter in the field.

**Check:** the row says **Saved**.

This save never asks for the host passphrase. It needs a recent sign-in, and it handles a value another Operator changed the same way the daily cap does.

### Turn the version check off

Operators turn the hourly check for a newer release off or on on the **Instance** tab, on **Overview**, with the **Version check** box under **Updates**. The box saves when you click it, with no restart and no host passphrase. Off, the instance stops asking and the version notice goes; on again, it asks the next time the version is read. The **Release file address** row above it is read-only: it is set in `mergebrief.config.yaml` ([Turn off or mirror the update check](../self-host/upgrade.md#turn-off-or-mirror-the-update-check)).

**Check:** the row says **Saved**.

### Change the attachment limits

Operators change what one reviewer may attach, and the largest image or video a brief shows, on the **Instance** tab, on **Data**, under **Attachments** ([Attachments](../self-host/attachments.md)).

1. Change any of the four fields: **Files one reviewer may attach**, **Total size one reviewer may attach** (at least 10 MB), **Counted over** (minutes), and **Largest image or video shown**. Each is a whole number, 1 or more.
2. Click **Save**, or press Enter in a field. The four limits save together; **Cancel** puts the saved ones back.

**Check:** the form says **Saved**. The next upload or image read is held to the new limits, with no restart. A reviewer's open window keeps its count and now ends at its start plus the new window length. This save never asks for the host passphrase.

### Change how long data is kept

Operators set how long closed pull requests and audit history are kept on the **Instance** tab, on **Data**, under **Retention** ([Data, retention and scaling](../self-host/data-and-scaling.md#prune-closed-pull-requests)). **Closed pull requests** takes a window of 1 to 36,500 days, and **Audit history** 30 to 36,500 days; **Keep forever** erases nothing.

1. Pick a window from the row's menu.
2. A longer window, or **Keep forever**, saves with **Save**.
3. A shorter window, or a first window after **Keep forever**, erases data for good, so the row says what goes and asks you to type the window back, such as `90 days`. Type it, then click **Shorten to 90 days**. **Cancel** puts the saved window back.

On an instance whose host sets a passphrase, a shorter window then asks for it, and every save needs a recent sign-in. Nothing is erased when you save: the next nightly purge erases what falls outside the new window, and it cannot be undone after that.

**Check:** the row says **Saved** and shows the new window. The **Record writes inside the instance** row above the two windows is read-only: it is set in `mergebrief.config.yaml`.

### Add or remove an account whose installations count

Operators change this list on the **Instance** tab, under **Access**, in **Organizations and accounts**. It is the `allowed.accounts` list: anyone in an installation of MergeBrief's GitHub App on a listed organization or personal account may sign in ([Who can sign in](../self-host/security-model.md#who-can-sign-in)). A change applies at once, with no restart.

1. Click **Add an account**. MergeBrief asks GitHub which accounts the App is installed on and lists the ones not already on the list.
2. Click **Add** beside the account. Each account is added on its own; there is no select-all.
3. To take an account off, click the trash button on its row, then **Remove account**.

**Check:** the page says anyone in an installation on the account may now sign in, and its row joins the list. Once an account is removed, the people it let in cannot sign in again or start a brief unless another entry still names them; a session they already have can read until it is next renewed.

An account the App is not installed on is not offered, and one the App has since left is refused. A row shows the login GitHub answered when the account was added, as plain text, and an account copied from the config file shows only its id. The list holds 1000 accounts. Saves ask for a recent sign-in as the people's do, below.

### Add or remove a person who may sign in

Operators change this list on the **Instance** tab, under **Access**, in **People who may sign in**. It is the `allowed.users` list ([Who can sign in](../self-host/security-model.md#who-can-sign-in)), and a change applies at once, with no restart.

1. Type the person's exact GitHub login under **GitHub login** and click **Look up**.
2. Check the name, the avatar and the GitHub user id on the card. Click **Add** with their login, or **Not them** to start over.
3. To take someone off, click the trash button on their row, then **Remove person**.

**Check:** the page says the person may now sign in, and their row joins the list. A removed person cannot sign in again or start a brief; a session they already have can read until GitHub next renews it, about every 8 hours of use.

A save needs a GitHub sign-in from the last 15 minutes. With an older one, a dialog names the change and **Continue with GitHub** opens the sign-in in a separate window. The page stays open and saves once you are signed in as the same account. If your browser blocks the window, allow pop-ups for the site and continue again; **Sign in in this tab** leaves the page and drops the change.

On an instance whose host sets a passphrase, adding an account or a person also asks for it: **Host passphrase** on **Access** reads **On**. Type it in the dialog and click **Save**, or type it before **Continue with GitHub** when the dialog also asks you to sign in. The passphrase goes out with that one save and is not kept in the browser. A wrong one opens the dialog again; after five wrong tries within 15 minutes of the first, adding is locked for 15 minutes for every Operator, and removing still works. Whoever runs the host has the passphrase ([Require a host passphrase for loosening changes](../self-host/security-model.md#require-a-host-passphrase-for-loosening-changes)).

A row shows the login MergeBrief stored when the person was added, as plain text, and a person copied from the config file shows only their id. The id is what grants access, so a renamed account keeps its access under its old login here. Only people can be added: an organization or a bot is refused. The list holds 1000 people.

### Sign out

Click **Sign out** in the account menu, then **This device** or **Everywhere**. Signing out everywhere ends your sessions; your API tokens keep working until you revoke them.
