<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Cấu trúc src

- `app/`: chỉ khai báo route. `page.tsx` export lại trang từ `features`; `api/**/route.ts` xử lý request.
- `features/<tính năng>/`: mọi thứ của một tính năng nằm cùng chỗ. `PascalCase.tsx` là giao diện, `kebab-case.ts` là logic. Trang đầy đủ đặt tên `<Tên>Page.tsx`.
- `components/ui`: thành phần gốc (shadcn). `components/shared`: dùng ở nhiều tính năng. `components/layout`: khung app.
- `server/`: database, đăng nhập, phân quyền sổ. Chỉ chạy ở server; giao diện chỉ được import type.
- `lib/`, `hooks/`: tiện ích chung, không thuộc tính năng nào.

Phụ thuộc đi một chiều: `app → features → server, components, lib`. ESLint chặn chiều ngược lại.

Code mới của một tính năng đặt trong `features`; chỉ chuyển ra `shared` hoặc `lib` khi có từ hai tính năng dùng. File logic được `tests/` import thì dùng đường dẫn tương đối kèm đuôi `.ts`, vì test chạy bằng Node không hiểu alias `@/`.
