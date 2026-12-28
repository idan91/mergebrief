-- contracts 0.6.3
-- Removes the copies of GitHub reviews and comments that reading a conversation
-- used to store. Nothing reads them, and an edit or deletion on GitHub never
-- reached them. The request record of each brief stays.
DELETE FROM "combined_observation" WHERE "source_key" <> 'request';
