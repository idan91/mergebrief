CREATE FUNCTION public.stamp_comparison_body_digest() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  NEW.body_digest := encode(sha256(convert_to(NEW.body, 'UTF8')), 'hex');
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER stamp_comparison_body_digest
BEFORE INSERT OR UPDATE OF body, body_digest ON public.comparison_marks
FOR EACH ROW EXECUTE FUNCTION public.stamp_comparison_body_digest();
--> statement-breakpoint
UPDATE public.comparison_marks SET body_digest = '' WHERE body_digest = '';
--> statement-breakpoint
CREATE TRIGGER stamp_comparison_body_digest
BEFORE INSERT OR UPDATE OF body, body_digest ON public.delta
FOR EACH ROW EXECUTE FUNCTION public.stamp_comparison_body_digest();
--> statement-breakpoint
UPDATE public.delta SET body_digest = '' WHERE body_digest = '';
--> statement-breakpoint
CREATE TRIGGER stamp_comparison_body_digest
BEFORE INSERT OR UPDATE OF body, body_digest ON public.revision_narrative
FOR EACH ROW EXECUTE FUNCTION public.stamp_comparison_body_digest();
--> statement-breakpoint
UPDATE public.revision_narrative SET body_digest = '' WHERE body_digest = '';
