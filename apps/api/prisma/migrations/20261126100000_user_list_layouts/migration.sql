-- D93, К4 і О1: a person's own order and hidden columns of the lists of clients and objects. Additive: a new type and a
-- new table, no row of another table is touched. No row means the standard view, so the old image works on it as before.
-- NOT NULL by hand on the arrays: Prisma writes a list as nullable, and the app reads a missing one as no view at all.
-- CreateEnum
CREATE TYPE "layout_list" AS ENUM ('subscribers', 'objects');

-- CreateTable
CREATE TABLE "user_list_layouts" (
    "user_id" UUID NOT NULL,
    "list" "layout_list" NOT NULL,
    "column_order" TEXT[] NOT NULL,
    "hidden_columns" TEXT[] NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_list_layouts_pkey" PRIMARY KEY ("user_id","list")
);

-- AddForeignKey
ALTER TABLE "user_list_layouts" ADD CONSTRAINT "user_list_layouts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
