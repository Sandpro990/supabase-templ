import "dotenv/config"
import express, { json } from 'express';
import { createClient } from '@supabase/supabase-js';
import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';

const BUCKET = 'announcement-files';
const TABLE = 'Announcements'
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const app = express();
const PORT = process.env.PORT;

const SUPABASE_URL = process.env.SUPABASE_URL;
const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;

async function removeFile(supabase, filePath) {
  const { data, error } = await supabase.storage.from(BUCKET).remove([filePath]);
  if (error) console.error('Storage remove failed:', error.message);
  else if (!data?.length) console.warn('Storage remove deleted nothing for', filePath, '(check policies)');
}

function clientFor(req) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  return createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    global: { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

app.use(json());

app.get('/api/announcements', async (req, res) => {
  const { data, error } = await clientFor(req).from(TABLE).select('*');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.post('/api/announcements/create', upload.single('file'), async (req, res) => {
  const { header, announcement, author } = req.body || {};
  if (!header || !announcement || !author) {
    return res.status(400).json({ error: 'Missing information from the published announcement!' });
  }

  const supabase = clientFor(req);
  let file_path = req.body.file_path || null;

  if (req.file) {
    file_path = `${crypto.randomUUID()}${path.extname(req.file.originalname).toLowerCase()}`;
    const { error: upErr } = await supabase.storage
      .from(BUCKET)
      .upload(file_path, req.file.buffer, { contentType: req.file.mimetype });
    if (upErr) {
      const forbidden = String(upErr.statusCode) === '403';
      return res.status(forbidden ? 403 : 500).json({ error: upErr.message });
    }
  }

  const { data, error } = await supabase
    .from(TABLE)
    .insert({ header, announcement, author, modified: false, file_path })
    .select();

  if (error) {
    if (req.file) await removeFile(supabase, file_path);
    return res.status(error.code === '42501' ? 403 : 500).json({ error: error.message });
  }
  res.status(201).json(data[0]);
});

app.post('/api/announcements/delete', async (req, res) => {
  const { id } = req.body || {};
if (!id) return res.status(400).json({ error: 'Missing id' });
  const supabase = clientFor(req);

  const { data, error } = await supabase
    .from(TABLE)
    .delete()
    .eq('id', id)
    .select();

  if (error) return res.status(500).json({ error: error.message });
  if (!data.length) return res.status(403).json({ error: 'Not allowed, or announcement not found' });

  const filePath = data[0].file_path;
  if (filePath) await removeFile(supabase, filePath);

  res.json({ data });
});

app.post('/api/announcements/modify', upload.single('file'), async (req, res) => {
  const { id, header, announcement, author, remove_file } = req.body || {};
  if (!id) return res.status(400).json({ error: 'Missing id' });

  const supabase = clientFor(req);

  const { data: old, error: oldErr } = await supabase
    .from(TABLE)
    .select('file_path')
    .eq('id', id)
    .single();
  if (oldErr || !old) return res.status(404).json({ error: 'Announcement not found' });

  let file_path = old.file_path;
  let newPath = null;

  if (req.file) {
    newPath = `${crypto.randomUUID()}${path.extname(req.file.originalname).toLowerCase()}`;
    const { error: upErr } = await supabase.storage
      .from(BUCKET)
      .upload(newPath, req.file.buffer, { contentType: req.file.mimetype });

    if (upErr) {
      const forbidden = String(upErr.statusCode) === '403';
      return res.status(forbidden ? 403 : 500).json({ error: upErr.message });
    }
    file_path = newPath;
  } else if (remove_file === 'true') {
    file_path = null;
  }

  const { data, error } = await supabase
    .from(TABLE)
    .update({ header, announcement, author, modified: true, file_path })
    .eq('id', id)
    .select();

  if (error || !data.length) {
    if (newPath) await removeFile(supabase, newPath);
    if (error) return res.status(500).json({ error: error.message });
    return res.status(403).json({ error: 'Not allowed, or announcement not found' });
  }

  if (old.file_path && old.file_path !== file_path) {
    await removeFile(supabase, old.file_path);
  }

  res.json({ data });
});

app.post('/api/files/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const filePath = `${crypto.randomUUID()}${path.extname(req.file.originalname).toLowerCase()}`;
  const supabase = clientFor(req);

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(filePath, req.file.buffer, { contentType: req.file.mimetype });

  if (error) {
    const forbidden = String(error.statusCode) === '403';
    return res.status(forbidden ? 403 : 500).json({ error: error.message });
  }

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(filePath);
  res.status(201).json({ path: filePath, url: data.publicUrl });
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

app.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));