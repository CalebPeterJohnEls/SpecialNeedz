-- Additive migration. Run once before deploying the updated website.
ALTER TABLE public.memories ADD COLUMN IF NOT EXISTS parts text[];
ALTER TABLE public.memories ADD COLUMN IF NOT EXISTS media_mime text;
-- Restrict chunk references to the uploader's own folder.
CREATE OR REPLACE FUNCTION public.valid_scrapbook_parts(paths text[], uid uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT paths IS NULL OR (cardinality(paths) BETWEEN 2 AND 8 AND NOT EXISTS (SELECT 1 FROM unnest(paths) p WHERE p IS NULL OR p NOT LIKE uid::text || '/%'));
$$;
ALTER TABLE public.memories ADD CONSTRAINT scrapbook_parts_valid CHECK (public.valid_scrapbook_parts(parts,owner));
-- Allow cleanup of failed uploads, but not media referenced by saved memories.
CREATE POLICY scrapbook_cleanup_unreferenced ON storage.objects FOR DELETE TO authenticated USING (
 bucket_id='scrapbook' AND public.is_member() AND (storage.foldername(name))[1]=auth.uid()::text
 AND NOT EXISTS (SELECT 1 FROM public.memories m WHERE m.path=storage.objects.name OR m.poster=storage.objects.name OR storage.objects.name=ANY(m.parts))
);
