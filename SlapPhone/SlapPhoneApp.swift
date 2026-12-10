import SwiftUI

@main
struct SlapPhoneApp: App {
    @StateObject private var controller = SlapController()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(controller)
                .preferredColorScheme(.dark)
        }
    }
}
