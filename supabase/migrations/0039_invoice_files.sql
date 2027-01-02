-- Invoices and receipts emailed to guests (api/messages.js 'send-docs') keep their PDF in the chat, next to the photos
-- and videos: the private bucket inbox-media takes PDFs too. Safe to re-run.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    update storage.buckets set allowed_mime_types = array['image/jpeg', 'image/png', 'video/mp4', 'video/3gpp', 'application/pdf'] where id = 'inbox-media';
  end if;
end $$;
