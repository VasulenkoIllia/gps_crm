import { objectFileParamsSchema, objectFileQuerySchema, type ObjectFileList } from "@gps_crm/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { activityContext, can, recordScope } from "../../core/access/access.js";
import { API_PREFIX, OBJECT_UPLOAD_RATE_LIMIT, type AppDeps } from "../../core/deps.js";
import { contentDisposition } from "../../core/http/content-disposition.js";
import { readFileUpload } from "../../core/http/file-upload.js";
import { changing, idOf } from "../../core/http/route-helpers.js";
import { parseInput } from "../../core/http/validate.js";
import {
  listObjectFiles,
  objectFileRefused,
  readObjectFile,
  removeObjectFile,
  uploadObjectFile,
} from "./objects.files.service.js";

const PATH = `${API_PREFIX}/objects/:id/files`;
const NO_CONTENT = 204;

// objects.md П28: who sees the object sees its files, who changes it adds and takes them off
export function registerObjectFileRoutes(app: FastifyInstance, deps: AppDeps): void {
  const read = { config: { access: can("objects.read") } };
  const write = { config: { access: can("objects.write") } };

  app.get(PATH, read, (request): Promise<ObjectFileList> => {
    return listObjectFiles(deps, recordScope(request), idOf(request));
  });

  app.post(
    PATH,
    { config: { ...write.config, rateLimit: OBJECT_UPLOAD_RATE_LIMIT } },
    changing(async (request, id) => {
      const upload = await readFileUpload(request, objectFileRefused);
      await uploadObjectFile(deps, activityContext(request), recordScope(request), id, upload);
    }),
  );

  // No HEAD: it would read the file and write a download to the journal for a look at its headers
  const readFile = { ...read, exposeHeadRoute: false };
  app.get(`${PATH}/:fileId`, readFile, async (request: FastifyRequest, reply: FastifyReply) => {
    const ids = parseInput(objectFileParamsSchema, request.params);
    const { disposition } = parseInput(objectFileQuerySchema, request.query);
    const file = await readObjectFile(deps, activityContext(request), recordScope(request), ids, disposition);
    return reply
      .header("content-type", file.mime)
      .header("content-disposition", contentDisposition(file.disposition, file.name))
      .header("cache-control", "private, no-store")
      .send(file.content);
  });

  // Two ids in the path, so `changing` does not fit
  app.post(`${PATH}/:fileId/remove`, write, async (request: FastifyRequest, reply: FastifyReply) => {
    const ids = parseInput(objectFileParamsSchema, request.params);
    await removeObjectFile(deps, activityContext(request), recordScope(request), ids);
    return reply.code(NO_CONTENT).send();
  });
}
