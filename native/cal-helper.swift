// 맥 캘린더 앱(EventKit)에서 일정을 읽어 JSON으로 내보내는 작은 도우미
// 사용법:
//   cal-helper status                     권한 상태만
//   cal-helper request                    권한 요청(처음 한 번 허용 창)
//   cal-helper calendars                  캘린더 목록
//   cal-helper events <fromISO> <toISO> [캘린더ID,...]
// 출력: 항상 JSON 한 줄. 종일·"한가함"·취소·내가 거절한 일정은 뺀다
import EventKit
import Foundation

let store = EKEventStore()

func emit(_ obj: [String: Any]) {
    let data = try! JSONSerialization.data(withJSONObject: obj, options: [])
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write("\n".data(using: .utf8)!)
}

func statusString() -> String {
    switch EKEventStore.authorizationStatus(for: .event) {
    case .notDetermined: return "notDetermined"
    case .restricted: return "restricted"
    case .denied: return "denied"
    case .authorized: return "authorized"
    case .fullAccess: return "authorized"
    case .writeOnly: return "writeOnly"
    @unknown default: return "unknown"
    }
}

func requestAccess() -> String {
    if statusString() == "authorized" { return "authorized" }
    let sem = DispatchSemaphore(value: 0)
    if #available(macOS 14.0, *) {
        store.requestFullAccessToEvents { _, _ in sem.signal() }
    } else {
        store.requestAccess(to: .event) { _, _ in sem.signal() }
    }
    _ = sem.wait(timeout: .now() + 120)
    return statusString()
}

let iso = ISO8601DateFormatter()
iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
let isoPlain = ISO8601DateFormatter()

func parseDate(_ s: String) -> Date? { iso.date(from: s) ?? isoPlain.date(from: s) }

let args = CommandLine.arguments
let cmd = args.count > 1 ? args[1] : "status"

switch cmd {
case "status":
    emit(["status": statusString()])

case "request":
    emit(["status": requestAccess()])

case "calendars":
    guard statusString() == "authorized" else { emit(["status": statusString(), "calendars": []]); break }
    let cals = store.calendars(for: .event).map { c -> [String: Any] in
        [
            "id": c.calendarIdentifier,
            "title": c.title,
            "source": c.source.title,
            "subscribed": c.type == .subscription || c.type == .birthday,
        ]
    }
    emit(["status": "authorized", "calendars": cals])

case "events":
    guard statusString() == "authorized" else { emit(["status": statusString(), "events": []]); break }
    guard args.count >= 4, let from = parseDate(args[2]), let to = parseDate(args[3]) else {
        emit(["status": "error", "error": "날짜 형식이 맞지 않아요", "events": []]); break
    }
    var calendars: [EKCalendar]? = nil
    if args.count >= 5, !args[4].isEmpty {
        let ids = Set(args[4].split(separator: ",").map(String.init))
        calendars = store.calendars(for: .event).filter { ids.contains($0.calendarIdentifier) }
    }
    let predicate = store.predicateForEvents(withStart: from, end: to, calendars: calendars)
    let events = store.events(matching: predicate).compactMap { e -> [String: Any]? in
        if e.isAllDay { return nil }
        if e.availability == .free { return nil }
        if e.status == .canceled { return nil }
        if let me = e.attendees?.first(where: { $0.isCurrentUser }), me.participantStatus == .declined { return nil }
        return [
            "title": e.title ?? "일정",
            "start": iso.string(from: e.startDate),
            "end": iso.string(from: e.endDate),
            "calendar": e.calendar.title,
        ]
    }
    emit(["status": "authorized", "events": events])

default:
    emit(["status": "error", "error": "알 수 없는 명령"])
}
