/** What the Observatory's maintainers write by hand, independently of any evidence. */
import { z } from "zod";

const text = z.string().min(1);

const experienceSchema = z
  .strictObject({ id: text, label: text, subjects: z.array(text).readonly() })
  .readonly();

const issueLinkSchema = z.strictObject({ findingSlug: text, url: z.url() }).readonly();

export const experiencesFileSchema = z.strictObject({
  revision: text,
  experiences: z.array(experienceSchema).readonly(),
});

export const issuesFileSchema = z.strictObject({
  revision: text,
  associations: z.array(issueLinkSchema).readonly(),
});

export type Experience = z.infer<typeof experienceSchema>;
export type IssueLink = z.infer<typeof issueLinkSchema>;
