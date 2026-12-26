# How it works

Every rule between an X export and the dashboard. Steps 1 and 3 exist twice, in Python (`likes_explorer/`) and JavaScript
(`site/js/`), and `tools/check_insights.mjs` checks that both give the same answer. Step 4 is `site/dashboard.js` in both.
`tools/check_chance.mjs` shuffles the posts so that no pattern is real, and checks that the page then stays quiet.

## 1. Read the posts (`ingest.py`, `archive.js`)

1. Take only the likes and bookmarks files. Merge posts by ID, so one that is both liked and bookmarked counts once. If the
   text differs, keep the longest version.
2. Work out the date a post was **written** from its ID.
3. Estimate when each post was **liked**. X's archive gives no dates for likes, but lists them from newest to oldest. Nobody
   can like a post before it is written, so each like is dated to the newest post at or below it in the list. The estimate can
   be too early, never too late. It is used only if the order makes sense: at least 40% of likes must fall within 30 days of
   the post, and at least 20 points more than when the list is read backwards. Otherwise, and for bookmarks and other
   exports, the date written stands in.
4. Remove links and leading reply handles, then join up the spaces. This cleaned text is what the model reads.
5. A post with fewer than 3 letters or digits left is "unreadable". It is counted, but nothing else uses it.

## 2. Run the model (`encode.py`, `model.js`)

1. Put `title: none | text: ` before the text, as UCE Gemma expects. The web version reads at most 2,048 tokens of a post.
2. The text model turns it into an embedding: 768 numbers, scaled to length 1.
3. The concept layer gives each of 62,311 concepts a score from 0 to 1.
4. A concept is **on** if it is among the post's 128 highest and scores above 0.92278. Both limits are the UCE authors'.
   From here on a concept is simply on or off, except when a post's concepts are listed strongest first.

## 3. Prepare the insights (`build.py`, `insights.js`)

- **Which concepts count:** those on in at least 2 posts, or 3 from 1,000 posts up. Each belongs to one of the authors' three
  kinds: topics, words and names, language and style.
- **Twins:** two concepts are twins if the posts they share are at least 55% of the posts either is on in. Lists and the map
  show only the more common one.
- **Map positions:** average the embeddings of each concept's posts, after subtracting the average of all posts. UMAP places
  concepts with similar averages near each other (500 most common per kind, 12 neighbours).
- **More like this:** the 6 posts with the most similar embeddings.
- **Odd ones out:** the posts whose closest match is least similar.
- **Ordinary posts:** how many of 20,000 ordinary posts each concept is on in, from `site/ordinary.json`, to compare with.

### Where the ordinary posts come from (`tools/baseline_texts.py`, `tools/baseline.py`)

They are from "Dataset of 100m tweets" (Enryu, 2023, CC BY 4.0): one post that somebody liked from each of 20,000 accounts,
cleaned and read by the model in the same way as yours. The page gets only the counts, not the posts. Three things to know:

- They were gathered by early 2023, and half are from November 2018 to October 2022. Anything that has caught on since, such as
  AI, looks more unusual than it is today.
- They are in English. If you like posts in other languages, those languages will stand out.
- The collection is not a perfect cross-section of X.

## 4. Draw the page (`dashboard.js`)

All of this is worked out again whenever a filter changes. "Date" means the estimated date of the like where there is one, and
otherwise the date written. Post cards and the "Posted from" filter always use the date written.

Anything said to stand out has to pass a test at a **10% false discovery rate** (Benjamini and Hochberg): the more concepts are
tried, the stronger each one has to be. If nothing real is going on, a section should name something in at most about 10% of
cases.

- **What sets you apart (coral):** topics on in at least 3 of your posts, with a share at least 1.5 times that in ordinary
  posts, that pass a hypergeometric test. The number tried is every topic with 3 posts or more in the ordinary posts, not only
  those that turned up in yours, because all of them had the chance to. Listed by your number of posts times the log of how
  many times more common the topic is (counted as 50 at most). The title names the first three with a clear short name.
- **Islands:** the most common topics, up to 90, as long as the smallest can hold a name. Area is the number of posts, up to a
  limit for the very largest. Overlapping islands are pushed apart, so distances on screen are approximate. The coastlines are
  decoration. Words, names and styles are not on the map, but "Find a topic, word or style" searches them.
- **How your interests moved:** posts by month, quarter or year, depending on their spread. Each cell is the topic's share in
  that period divided by its share overall. A topic is listed if its posts are spread more unevenly than chance would explain
  (chi-square), and the section is hidden if none is. Where a period would expect under 5 of a topic's posts, the usual formula
  is unreliable, so the odds come from 20,000 random shuffles instead, or from joining neighbouring periods for topics with 400
  posts or more. Topics need 8 posts (or 0.4%). Periods with under 8 posts show a dash and are left out of the test.
- **What you bookmark, and what you only like:** the difference in share, in percentage points, for topics with 5 posts or
  more that pass an exact two-sided test (hypergeometric).
- **How the posts you like are written:** the same comparison with ordinary posts, for language and style. Shows the first 7.
- **Accounts you come back to:** the 10 accounts with the most posts. "Known for" is the concept whose share among that
  account's posts is furthest above its share overall, among those that pass a hypergeometric test. "A mix" if none does.
- **Often with:** concepts sharing at least 2 posts with the chosen one, ranked by the number shared times the log of how much
  that exceeds what chance would give. Only those that pass a hypergeometric test are shown.
- **Posts worth another look:** the first three odd ones out, or three at random.
