import type { GetServerSideProps } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "@/pages/api/auth/[...nextauth]";

const serialize = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

export const requireAdmin: GetServerSideProps = async ({ req, res }) => {
  const session: any = await getServerSession(req, res, authOptions);
  if (!session?.user?.admin) {
    return { notFound: true };
  }
  return { props: { session: serialize(session) } };
};