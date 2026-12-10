on run args
    if not (application "Camo Studio" is running) then error "Open Camo Studio and connect your iPhone."
    tell application "System Events" to tell application process "Camo Studio"
        if (count of windows) is 0 then error "Open the Camo Studio window and expand Video > Adjustments."
        tell scroll area 1 of splitter group 1 of window 1
            if not (exists (first slider whose description is "Flash level")) then error "In Camo Studio, open Video and expand Adjustments on the connected rear camera."
            set flashControl to first slider whose description is "Flash level"
            if not (enabled of flashControl) then error "The current Camo camera does not offer flash control."
            if (count of args) is 1 then
                set value of flashControl to ((item 1 of args as integer) / 100)
                delay 0.12
            end if
            return round ((value of flashControl) * 100)
        end tell
    end tell
end run
