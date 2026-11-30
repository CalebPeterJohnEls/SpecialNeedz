
const $ = id => document.getElementById(id);

const sb = supabase.createClient(
    'https://cjdcrjqyhrggjtprvurz.supabase.co',
    'sb_publishable_RfTzQ21nadsiBMzIqXfDHw_XDW4gdG4'
);

const bucket = sb.storage.from('scrapbook');

let user;
let profile;
let data = [];
let year = 'all';
let limit = 32;
let saved = false;

let favorites = new Set(
    JSON.parse(localStorage.getItem('sn-favorites') || '[]')
);

// ==========================================
// HELPER FUNCTIONS
// ==========================================

const el = (tag, text) => {
    const e = document.createElement(tag);
    e.textContent = text || '';
    return e;
};

const check = r => {
    if (r.error) throw r.error;
    return r.data;
};

const run = fn => async () => {
    try {
        await fn();
    } catch (e) {
        console.error(e);
        $('authstatus').textContent = e.message;
        alert(e.message);
    }
};

// ==========================================
// AUTHENTICATION AND ADMIN APPROVAL
// ==========================================

async function refresh() {
    $('privateMain').hidden = true;
    $('admin').replaceChildren();

    data = [];
    profile = null;

    $('gallery').replaceChildren();
    $('collage').replaceChildren();

    const session = check(await sb.auth.getSession());

    if (!session.session) {
        user = null;
        $('authstatus').textContent = 'Please sign in.';
        return;
    }

    user = check(await sb.auth.getUser()).user;

    if (!user) return;

    profile = check(
        await sb.from('profiles')
            .select('*')
            .eq('id', user.id)
            .maybeSingle()
    );

    if (!profile) {
        check(
            await sb.from('profiles').insert({
                id: user.id,
                name: (user.user_metadata?.name || 'Member')
                    .slice(0, 60)
            })
        );

        profile = check(
            await sb.from('profiles')
                .select('*')
                .eq('id', user.id)
                .single()
        );
    }

    if (!profile.approved) {
        $('authstatus').textContent =
            'Awaiting admin approval.';
        return;
    }

    $('authstatus').textContent =
        'Signed in as ' + profile.name;

    $('privateMain').hidden = false;

    if (profile.admin) {
        const profiles = check(
            await sb.from('profiles').select('*')
        );

        for (const p of profiles) {
            if (p.admin) continue;

            const button = el(
                'button',
                p.name + ' — ' +
                (p.approved ? 'Revoke' : 'Approve')
            );

            button.onclick = run(async () => {
                check(
                    await sb.from('profiles')
                        .update({
                            approved: !p.approved
                        })
                        .eq('id', p.id)
                );

                await refresh();
            });

            $('admin').append(button);
        }
    }

    await load();
}

// ==========================================
// REGISTER
// ==========================================

$('register').onclick = run(async () => {
    const name = $('nickname').value.trim();
    const password = $('password').value;

    if (!name || name.length > 60 || password.length < 8) {
        throw new Error(
            'Enter a name and password of at least 8 characters.'
        );
    }

    const result = check(
        await sb.auth.signUp({
            email: $('email').value.trim(),
            password: password,
            options: {
                data: { name },
                emailRedirectTo: location.href.split('#')[0]
            }
        })
    );

    $('authstatus').textContent =
        'Check your email, then sign in.';

    if (result.session) {
        await refresh();
    }
});

// ==========================================
// SIGN IN / SIGN OUT
// ==========================================

$('login').onclick = run(async () => {
    check(
        await sb.auth.signInWithPassword({
            email: $('email').value.trim(),
            password: $('password').value
        })
    );

    $('password').value = '';

    await refresh();
});

$('logout').onclick = run(async () => {
    check(await sb.auth.signOut());
    location.reload();
});

$('check').onclick = run(refresh);

// ==========================================
// LOAD MEMORIES FROM SUPABASE
// ==========================================

async function load() {
    data = check(
        await sb.from('memories')
            .select('*')
            .order('year')
    );

    const paths = [
        ...new Set(
            data.flatMap(m => [
                m.path,
                m.poster
            ]).filter(Boolean)
        )
    ];

    const urls = {};

    for (let i = 0; i < paths.length; i += 100) {
        const signedUrls = check(
            await bucket.createSignedUrls(
                paths.slice(i, i + 100),
                3600
            )
        );

        for (const item of signedUrls) {
            if (item.signedUrl) {
                urls[item.path] = item.signedUrl;
            } else {
                console.warn(
                    'Unable to sign media URL:',
                    item.path,
                    item.error
                );
            }
        }
    }

    for (const m of data) {
        m.src = urls[m.path];

        m.thumb = urls[m.poster] ||
            (m.type === 'photo' ? m.src : null);
    }

    render();

    await restoreBanner();
}

// ==========================================
// RESTORE ORIGINAL BANNER PHOTOGRAPHS
// ==========================================

async function restoreBanner() {
    const collage = $('collage');

    if (!collage) {
        console.error('Collage element not found.');
        return;
    }

    collage.replaceChildren();

    // Original administrator storage folder.
    // This remains the same for every approved member.

    const owner =
        '8c586271-39e2-40b7-9825-d89e914e2ef0';

    collage.style.display = 'grid';
    collage.style.gridTemplateColumns =
        'repeat(2, minmax(0, 1fr))';
    collage.style.alignItems = 'center';
    collage.style.gap = '12px';

    async function addBanner(paths, alt, rotation) {
        for (const path of paths) {
            if (!path) continue;

            try {
                const { data: signed, error } =
                    await bucket.createSignedUrl(path, 3600);

                if (error) throw error;

                if (!signed?.signedUrl) {
                    throw new Error('Missing signed URL');
                }

                const img = document.createElement('img');

                img.alt = alt;
                img.loading = 'eager';

                img.style.width = '100%';
                img.style.height = 'clamp(120px, 20vw, 260px)';
                img.style.objectFit = 'contain';
                img.style.display = 'block';
                img.style.background = '#263b3d';

                // Wait until the image has actually loaded.

                await new Promise((resolve, reject) => {
                    img.onload = resolve;

                    img.onerror = () => reject(
                        new Error('Image could not be loaded')
                    );

                    img.src = signed.signedUrl;
                });

                const frame = document.createElement('div');

                frame.className = 'polaroid';

                frame.style.background = '#f9fff2';
                frame.style.padding = '8px 8px 24px';
                frame.style.boxShadow =
                    '3px 5px 0 #244c4b66';
                frame.style.transform =
                    `rotate(${rotation}deg)`;
                frame.style.position = 'relative';
                frame.style.minWidth = '0';

                frame.appendChild(img);
                collage.appendChild(frame);

                console.log('Banner loaded:', alt);

                return true;

            } catch (error) {
                console.warn(
                    'Banner error:',
                    path,
                    error.message
                );
            }
        }

        console.error('Banner unavailable:', alt);

        return false;
    }

    // LEFT: Mirror group photograph.

    await addBanner(
        [
            `${owner}/banner-group.jpg`
        ],
        'Mirror group photograph',
        -6
    );

    // RIGHT: Original arcade photograph.

    const arcade = data.find(m =>
        m.id ===
        '4ad6c318a008545e747b8a25a2391a27baa8096237135a0f34d34b6551bc0097'
    );

    await addBanner(
        [
            `${owner}/banner-arcade.jpg`,
            arcade?.path
        ],
        'Arcade photograph',
        7
    );

    console.log(
        'Banner frames:',
        collage.children.length
    );
}

// ==========================================
// FILTER MEMORIES
// ==========================================

function filtered() {
    return data.filter(m =>
        (year === 'all' || m.year === year) &&

        (
            $('kind').value === 'all' ||
            m.type === $('kind').value
        ) &&

        (!saved || favorites.has(m.id)) &&

        [m.title, m.caption]
            .join(' ')
            .toLowerCase()
            .includes(
                $('search').value.toLowerCase()
            )
    );
}

// ==========================================
// RENDER GALLERY
// ==========================================

function render() {
    const list = filtered();

    $('stats').textContent =
        data.length + ' MEMORIES';

    $('chapter').textContent =
        list.length + ' memories';

    $('gallery').replaceChildren();

    for (const m of list.slice(0, limit)) {
        const button = el('button');

        button.className = 'memory';

        const media = el(
            m.type === 'photo' || m.thumb
                ? 'img'
                : 'video'
        );

        const source = m.thumb || m.src;

        if (source) {
            media.src = source;
        }

        media.loading = 'lazy';

        if (media.tagName === 'VIDEO') {
            media.muted = true;
            media.preload = 'metadata';
            media.playsInline = true;
        }

        if (m.type === 'video') {
            const tile = el('div');

            tile.className = 'videoPreview';

            tile.style.cssText =
                'position:relative;' +
                'background:#07141c;' +
                'overflow:hidden;';

            media.style.objectFit = 'contain';

            tile.append(media);

            const play = el('span', '▶');

            play.className = 'playOverlay';

            play.style.cssText =
                'position:absolute;' +
                'top:50%;' +
                'left:50%;' +
                'transform:translate(-50%,-50%);' +
                'background:#07141cbb;' +
                'color:white;' +
                'border:2px solid #79e7a8;' +
                'border-radius:50%;' +
                'width:48px;' +
                'height:48px;' +
                'display:grid;' +
                'place-items:center;' +
                'font-size:22px;';

            tile.append(play);

            if (m.duration) {
                const duration = el(
                    'span',
                    Math.floor(m.duration / 60) +
                    ':' +
                    String(m.duration % 60)
                        .padStart(2, '0')
                );

                duration.className = 'duration';

                duration.style.cssText =
                    'position:absolute;' +
                    'bottom:8px;' +
                    'right:8px;' +
                    'background:#07141cdd;' +
                    'color:white;' +
                    'padding:3px 7px;' +
                    'border-radius:5px;' +
                    'font-size:12px;';

                tile.append(duration);
            }

            button.append(tile);

        } else {
            button.append(media);
        }

        button.append(
            el('small', m.year + ' / ' + m.type),
            el('b', m.title)
        );

        button.onclick = run(() => show(m));

        $('gallery').append(button);
    }

    $('more').hidden = list.length <= limit;
}

// ==========================================
// MEMORY VIEWER
// ==========================================

async function show(m) {
    const body = $('viewbody');

    body.replaceChildren(
        el('h2', m.title),
        el('p', m.caption)
    );

    const media = el(
        m.type === 'photo' ? 'img' : 'video'
    );

    // Generate a fresh signed URL when opening a memory.

    const signed = check(
        await bucket.createSignedUrl(m.path, 3600)
    );

    media.src = signed.signedUrl;

    if (m.type === 'video') {
        media.controls = true;
        media.playsInline = true;
        media.preload = 'metadata';
    }

    body.append(media);

    // ======================================
    // EDIT TITLE AND CAPTION
    // ======================================

    const titleInput = el('input');
    const captionInput = el('textarea');

    const saveButton = el(
        'button',
        'Save title / caption'
    );

    titleInput.value = m.title || '';
    titleInput.maxLength = 200;

    captionInput.value = m.caption || '';

    saveButton.onclick = run(async () => {
        const title = titleInput.value.trim();
        const caption = captionInput.value.trim();

        if (!title) {
            throw new Error('Please enter a title.');
        }

        check(
            await sb.from('memories')
                .update({
                    title,
                    caption
                })
                .eq('id', m.id)
        );

        Object.assign(m, {
            title,
            caption
        });

        render();

        await show(m);
    });

    // ======================================
    // FAVOURITES / SAVE POINTS
    // ======================================

    const fav = el(
        'button',
        favorites.has(m.id)
            ? '♥ Remove save point'
            : '♡ Add save point'
    );

    fav.onclick = () => {
        if (favorites.has(m.id)) {
            favorites.delete(m.id);
        } else {
            favorites.add(m.id);
        }

        localStorage.setItem(
            'sn-favorites',
            JSON.stringify([...favorites])
        );

        fav.textContent = favorites.has(m.id)
            ? '♥ Remove save point'
            : '♡ Add save point';

        render();
    };

    body.append(
        titleInput,
        captionInput,
        saveButton,
        fav
    );

    // ======================================
    // SHARED COMMENTS
    // ======================================

    const commentsSection = el('section');

    commentsSection.className = 'comments';

    commentsSection.append(
        el('h3', 'PARTY CHAT')
    );

    const comments = check(
        await sb.from('comments')
            .select('*')
            .eq('memory_id', m.id)
            .order('date')
    );

    if (!comments.length) {
        commentsSection.append(
            el('p', 'No comments yet. Add to the lore!')
        );
    }

    for (const x of comments) {
        const item = el('div');

        item.className = 'comment-entry';

        item.append(
            el('strong', x.name),
            el(
                'time',
                new Date(x.date).toLocaleString()
            ),
            el('p', x.message)
        );

        if (profile.admin || x.owner === user.id) {
            const deleteButton = el(
                'button',
                'Delete comment'
            );

            deleteButton.onclick = run(async () => {
                check(
                    await sb.from('comments')
                        .delete()
                        .eq('id', x.id)
                );

                await show(m);
            });

            item.append(deleteButton);
        }

        commentsSection.append(item);
    }

    const nameInput = el('input');
    const messageInput = el('textarea');

    const postButton = el(
        'button',
        'Post comment'
    );

    nameInput.value = profile.name;
    nameInput.maxLength = 60;

    messageInput.placeholder = 'Add to the lore...';
    messageInput.maxLength = 2000;

    postButton.onclick = run(async () => {
        const name = nameInput.value.trim();
        const message = messageInput.value.trim();

        if (!name || !message) {
            throw new Error(
                'Please enter a name and comment.'
            );
        }

        check(
            await sb.from('comments').insert({
                memory_id: m.id,
                name,
                message
            })
        );

        await show(m);
    });

    commentsSection.append(
        nameInput,
        messageInput,
        postButton
    );

    body.append(commentsSection);

    if (!$('viewer').open) {
        $('viewer').showModal();
    }
}

// ==========================================
// YEARLY CHAPTERS
// ==========================================

$('years').replaceChildren();

for (const y of [
    'all',
    '2023',
    '2024',
    '2025',
    '2026',
    '2027'
]) {
    const button = el(
        'button',
        y === 'all' ? 'All chapters' : y
    );

    if (y === year) {
        button.classList.add('active');
    }

    button.onclick = () => {
        year = y;
        limit = 32;

        for (const b of $('years').children) {
            b.classList.remove('active');
        }

        button.classList.add('active');

        render();
    };

    $('years').append(button);
}

// ==========================================
// SEARCH AND MEDIA FILTERS
// ==========================================

$('search').oninput = () => {
    limit = 32;
    render();
};

$('kind').onchange = () => {
    limit = 32;
    render();
};

$('saved').onclick = () => {
    saved = !saved;

    $('saved').classList.toggle('active', saved);

    limit = 32;

    render();
};

$('more').onclick = () => {
    limit += 32;
    render();
};

// ==========================================
// RANDOM MEMORY
// ==========================================

$('random').onclick = run(async () => {
    const list = filtered();

    if (list.length) {
        const randomMemory =
            list[Math.floor(Math.random() * list.length)];

        await show(randomMemory);
    }
});

// ==========================================
// ADD NEW MEMORY
// ==========================================

$('add').onclick = () => {
    if (profile?.approved) {
        $('upload').showModal();
    } else {
        alert(
            'You must be signed in and approved.'
        );
    }
};

// ==========================================
// SHARED MEDIA UPLOADS
// ==========================================

$('uploadform').onsubmit = async e => {
    e.preventDefault();

    if (!profile?.approved || !user) {
        $('status').textContent =
            'You must be signed in and approved.';
        return;
    }

    const files = Array.from($('files').files);

    const submitButton = $('uploadform')
        .querySelector('button[type="submit"]');

    if (!files.length) {
        $('status').textContent =
            'Please select at least one file.';
        return;
    }

    const allowedTypes = [
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/gif',
        'video/mp4',
        'video/webm',
        'video/quicktime'
    ];

    let uploaded = 0;
    const failures = [];

    if (submitButton) {
        submitButton.disabled = true;
    }

    try {
        for (let i = 0; i < files.length; i++) {
            const file = files[i];

            $('status').textContent =
                `Uploading ${i + 1} of ${files.length}: ` +
                file.name;

            try {
                if (file.size > 50 * 1024 * 1024) {
                    throw new Error(
                        'File exceeds the 50 MiB limit.'
                    );
                }

                if (!allowedTypes.includes(file.type)) {
                    throw new Error(
                        'Unsupported file format.'
                    );
                }

                const id = crypto.randomUUID();

                const extension =
                    file.name.split('.').pop()
                        .replace(/[^a-zA-Z0-9]/g, '')
                        .toLowerCase();

                const path =
                    user.id + '/' + id +
                    (extension ? '.' + extension : '');

                check(
                    await bucket.upload(path, file, {
                        contentType: file.type,
                        upsert: false
                    })
                );

                check(
                    await sb.from('memories').insert({
                        id,
                        path,
                        year: $('year').value,
                        type: file.type.startsWith('video/')
                            ? 'video'
                            : 'photo',
                        title: (
                            $('title').value.trim() ||
                            file.name
                        ).slice(0, 200),
                        caption: $('caption').value.trim()
                    })
                );

                uploaded++;

            } catch (error) {
                console.error(
                    'Upload failed:',
                    file.name,
                    error
                );

                failures.push(
                    file.name + ': ' + error.message
                );
            }
        }

        await load();

        if (failures.length) {
            $('status').textContent =
                `${uploaded} uploaded. ` +
                `${failures.length} failed. ` +
                failures.join(' | ');
        } else {
            $('status').textContent =
                `${uploaded} memories uploaded successfully!`;

            $('uploadform').reset();
        }

    } catch (error) {
        console.error(error);

        $('status').textContent = error.message;

    } finally {
        if (submitButton) {
            submitButton.disabled = false;
        }
    }
};

// ==========================================
// START APPLICATION
// ==========================================

console.log('Special Needz — Banner Fix Loaded');

run(refresh)();
