-- What I Stand On: the shared wall.
-- Run this once in your Supabase project: Dashboard > SQL Editor > New query > Run.

create table public.wall_posts (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  -- one small JPEG, stored as text. The checks keep anything else out.
  img text not null check (img like 'data:image/jpeg;base64,%' and length(img) < 200000)
);

alter table public.wall_posts enable row level security;

grant select, insert on public.wall_posts to anon;

-- Visitors can look at the wall and add to it. Nobody can edit or delete
-- from the website; you remove posts in the Table Editor.
create policy "Anyone can view the wall" on public.wall_posts
  for select to anon using (true);

create policy "Anyone can post to the wall" on public.wall_posts
  for insert to anon with check (true);
