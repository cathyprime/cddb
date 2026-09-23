const std = @import("std");
const pq = @import("libpq");
const httpz = @import("httpz");
const loadEnv = @import("zenv").loadEnv;

pub fn main(init: std.process.Init) !void {
    if (@import("builtin").mode == .Debug) {
        try loadEnv(init.io, init.environ_map, ".env");
        var it = init.environ_map.iterator();
        while (it.next()) |kv| {
            std.debug.print("{s}={s}\n", .{ kv.key_ptr.*, kv.value_ptr.* });
        }
    }

    // const allocator = init.gpa;
    // var server = httpz.Server(void).init(init.io, allocator, .{
    //     .address = .all()
    // })
    // std.debug.print("Hello, world!\n", .{});
}
