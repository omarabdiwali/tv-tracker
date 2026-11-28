import type { IUser } from "@/utils/types";
import NextAuth, { AuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";

const isAdminEmail = (email?: string | null) =>
  !!email &&
  !!process.env.ADMIN_EMAIL &&
  email.toLowerCase() === process.env.ADMIN_EMAIL.toLowerCase();

export const authOptions: AuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_SECRET as string,
      profile(profile) {
        return {
          id: profile.sub,
          name: profile.name,
          image: profile.picture,
          email: profile.email
        }
      },
    })
  ],
  callbacks: {
    async jwt({ token, user, account }) {
      if (account && account.providerAccountId) {
        const [{ default: dbConnect }, { default: Users }] = await Promise.all([
          import("@/utils/dbConnect"),
          import("@/models/Users"),
        ]);

        await dbConnect();
        const incomingEmail = user?.email || token?.email;
        let dbUser: IUser | null = await Users.findOne({ googleId: account.providerAccountId });

        if (dbUser && (incomingEmail && dbUser.email != incomingEmail)) {
          dbUser.email = incomingEmail;
          await dbUser.save();
        } else if (!dbUser) {
          dbUser = await Users.create({ googleId: account.providerAccountId, email: incomingEmail });
        }
        
        token.userId = dbUser?._id.toString();
      }
      
      token.admin = isAdminEmail(token.email);
      return token;
    },
    async session({ session, token } : { session: any, token: any }) {
      if (session.user) {
        session.user.id = token.userId;
        session.user.admin = token.admin === true;
      }
      return session;
    },
  },
  secret: process.env.SECRET
}

export default NextAuth(authOptions);