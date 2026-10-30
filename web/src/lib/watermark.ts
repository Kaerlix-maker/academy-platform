// Short, stable code shown on the video watermark and in the admin user list.
// It is the first 8 characters of the user id, so the admin can search by it.
export const studentCode = (userId: string) => userId.replace(/-/g, "").slice(0, 8).toUpperCase();
