"""Read liked and bookmarked posts from X exports into one list, merged by post ID.

Accepted inputs (files, or folders containing them):
  * the official X archive: the .zip, its unzipped folder, or like.js / bookmark.js on their own
  * JSON or CSV from twitter-web-exporter, or any JSON/CSV with an ID (or URL) and a text column
"""
import csv
import html
import io
import json
import re
import zipfile
from datetime import datetime, timezone
from pathlib import Path

LIKED, SAVED = 1, 2
ARCHIVE_NAME = re.compile(r'^(likes?|bookmarks?)(?:-part(\d+))?\.js$', re.I)
TWITTER_EPOCH_MS = 1288834974657
FIRST_SNOWFLAKE = 29_700_859_247  # Earlier post IDs were sequential and carry no date.

# X substitutes a notice for the text of posts it can no longer show.
UNAVAILABLE = re.compile(
    r"^(you.re unable to view this|this (post|tweet) (is|was|from)\b.*(unavailable|deleted|suspended|no longer)"
    r"|this (post|tweet) is (unavailable|from a suspended account))", re.I)

ID_KEYS = ('id', 'tweetId', 'tweet_id', 'rest_id', 'id_str', 'postId', 'post_id')
TEXT_KEYS = ('full_text', 'fullText', 'text', 'content', 'tweet_text', 'Tweet Text', 'Content')
HANDLE_KEYS = ('screen_name', 'username', 'handle', 'author_username', 'user_screen_name', 'Screen Name')
NAME_KEYS = ('name', 'author_name', 'user_name', 'Profile Name')
DATE_KEYS = ('created_at', 'createdAt', 'date', 'Date', 'tweeted_at')
URL_KEYS = ('url', 'expandedUrl', 'tweet_url', 'link', 'URL')


def _first(row, keys):
    for key in keys:
        value = row.get(key)
        if value not in (None, ''):
            return value
    return None


def _truthy(value):
    return value is True or str(value).strip().lower() in ('true', '1')


def _post_id(row):
    value = _first(row, ID_KEYS)
    if value is not None and re.fullmatch(r'\d+', str(value).strip()):
        return str(value).strip()
    match = re.search(r'/status(?:es)?/(\d+)', str(_first(row, URL_KEYS) or ''))
    return match.group(1) if match else None


def _posted_at(post_id, row):
    """Seconds since 1970, from the ID when it encodes one (exact), else from a date column."""
    if int(post_id) >= FIRST_SNOWFLAKE:
        return ((int(post_id) >> 22) + TWITTER_EPOCH_MS) // 1000
    raw = _first(row, DATE_KEYS)
    if raw is None:
        return None
    raw = str(raw).strip()
    for parse in (lambda s: datetime.fromisoformat(s.replace('Z', '+00:00')),
                  lambda s: datetime.strptime(s, '%Y-%m-%d %H:%M:%S %z'),
                  lambda s: datetime.strptime(s, '%a %b %d %H:%M:%S %z %Y')):
        try:
            when = parse(raw)
        except ValueError:
            continue
        return int((when if when.tzinfo else when.replace(tzinfo=timezone.utc)).timestamp())
    return None


def like_dates(written):
    """When each post was liked, from when each was written, in the order X's archive lists the likes; None if unclear.

    The archive runs from the newest like to the oldest, without dates. Nobody can like a post before it is written, so
    each like is at least as recent as every post further down the list. Most likes are of fresh posts, which keeps this
    close. That is also the test of the order itself: read the right way, many likes fall soon after the post.
    """
    if len(written) < 20:
        return None

    def newest_first(times):
        out, latest = [], 0
        for t in reversed(times):
            latest = max(latest, t)
            out.append(latest)
        return out[::-1]
    down, up = newest_first(written), newest_first(written[::-1])[::-1]
    fresh = [sum(a - b <= 30 * 86400 for a, b in zip(dates, written)) / len(written) for dates in (down, up)]
    best = down if fresh[0] >= fresh[1] else up
    # A list sorted by post date also looks fresh, but says nothing about when the likes happened.
    return best if max(fresh) >= .4 and abs(fresh[0] - fresh[1]) >= .2 and best != list(written) else None


def clean_text(text):
    """The text the model reads: no links or leading reply handles, which would drown out the topic."""
    text = re.sub(r'https?://\S+', ' ', text)
    text = re.sub(r'^(\s*@\w+)+', ' ', text)
    return re.sub(r'\s+', ' ', text).strip()


def _source_from_name(name):
    name = name.lower()
    flags = (SAVED if 'bookmark' in name or 'saved' in name else 0) | (LIKED if re.search(r'like|favou?rite', name) else 0)
    return flags if flags in (LIKED, SAVED) else 0


def _rows_from_archive_js(raw):
    records = json.loads(raw[raw.index('['):raw.rindex(']') + 1])
    for record in records:
        # Each entry is wrapped, as in {"like": {"tweetId": ...}}.
        inner = next((v for v in record.values() if isinstance(v, dict)), None) if len(record) == 1 else None
        yield inner or record


def _rows_from_json(raw):
    data = json.loads(raw)
    if isinstance(data, dict):
        data = next((v for v in data.values() if isinstance(v, list)), [])
    return [row for row in data if isinstance(row, dict)]


def _rows_from_csv(raw):
    csv.field_size_limit(10 ** 9)
    # twitter-web-exporter writes line breaks inside cells as a literal \n.
    return [{k: v.replace('\\n', '\n') if isinstance(v, str) else v for k, v in row.items() if k}
            for row in csv.DictReader(io.StringIO(raw))]


def _documents(path):
    """Yield (name, raw text, which archive it is from) for every readable export at `path`."""
    if path.is_dir():
        for child in sorted(path.rglob('*')):
            if child.is_file() and (child.suffix.lower() in ('.zip', '.json', '.csv') or ARCHIVE_NAME.match(child.name)):
                # An unzipped archive holds many unrelated files; only its likes and bookmarks matter.
                yield from _documents(child)
    elif path.suffix.lower() == '.zip':
        with zipfile.ZipFile(path) as archive:
            for name in archive.namelist():
                if ARCHIVE_NAME.match(Path(name).name):
                    yield Path(name).name, archive.read(name).decode('utf-8-sig'), str(path)
    else:
        yield path.name, path.read_text(encoding='utf-8-sig'), str(path.parent)


def load_posts(paths, assume=0):
    """Return (posts, report). `assume` labels rows whose file does not say liked or saved."""
    posts, report, orders = {}, {'files': [], 'no_id': 0, 'unlabelled': []}, {}
    for path in map(Path, paths):
        if not path.exists():
            raise FileNotFoundError(f'No such file or folder: {path}')
        for name, raw, archive in _documents(path):
            suffix = Path(name).suffix.lower()
            rows = list(_rows_from_archive_js(raw) if suffix == '.js' else
                        _rows_from_csv(raw) if suffix == '.csv' else _rows_from_json(raw))
            by_name, used, unlabelled, listed = _source_from_name(name), 0, 0, []
            for row in rows:
                post_id = _post_id(row)
                if post_id is None:
                    report['no_id'] += 1
                    continue
                source = by_name | (LIKED if _truthy(row.get('favorited')) else 0) \
                                 | (SAVED if _truthy(row.get('bookmarked')) else 0) or assume
                if not source:
                    unlabelled += 1
                    continue
                used += 1
                listed.append(post_id)
                text = html.unescape(str(_first(row, TEXT_KEYS) or '')).strip()
                if UNAVAILABLE.match(text):
                    text = ''
                handle = str(_first(row, HANDLE_KEYS) or '').lstrip('@')
                post = posts.setdefault(post_id, dict(id=post_id, text='', handle='', name='', source=0,
                                                      posted=_posted_at(post_id, row), liked=None))
                post['source'] |= source
                # Archives shorten long posts, so keep the fullest version seen (links do not count).
                if not post['text'] or len(clean_text(text)) > len(clean_text(post['text'])):
                    post['text'] = text
                post['handle'] = post['handle'] or (handle if re.fullmatch(r'\w{1,30}', handle) else '')
                post['name'] = post['name'] or str(_first(row, NAME_KEYS) or '')
            report['files'].append((name, used))
            part = ARCHIVE_NAME.match(name)
            if part and by_name == LIKED:
                orders.setdefault(archive, []).append((int(part[2] or 0), listed))
            if unlabelled:
                report['unlabelled'].append((name, unlabelled))
    for parts in orders.values():
        ids = [i for _, listed in sorted(parts, key=lambda p: p[0]) for i in listed if int(i) >= FIRST_SNOWFLAKE]
        for i, when in zip(ids, like_dates([posts[i]['posted'] for i in ids]) or []):
            posts[i]['liked'] = posts[i]['liked'] or when
    result = sorted(posts.values(), key=lambda p: int(p['id']))
    for post in result:
        post['clean'] = clean_text(post['text'])
        post['readable'] = len(re.findall(r'\w', post['clean'])) >= 3
    return result, report
